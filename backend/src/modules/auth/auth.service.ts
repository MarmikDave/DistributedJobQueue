import {
  Injectable,
  UnauthorizedException,
  ConflictException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { User } from '../../infrastructure/database/entities/user.entity';
import { Tenant } from '../../infrastructure/database/entities/tenant.entity';
import { RefreshToken } from '../../infrastructure/database/entities/refresh-token.entity';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { RegisterDto, LoginDto } from './dto/auth.dto';

export interface JwtPayload {
  sub: string;
  tenantId: string;
  email: string;
  role: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER';
  jti: string;
}

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepo: Repository<RefreshToken>,
    private readonly jwtService: JwtService,
    private readonly redisService: RedisService,
    private readonly dataSource: DataSource,
  ) {}

  async register(
    dto: RegisterDto,
  ): Promise<{ userId: string; tenantId: string }> {
    const { email, password, tenantName } = dto;

    // Generate slug from tenantName
    const tenantSlug = tenantName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    // Check slug uniqueness
    const existingTenant = await this.tenantRepo.findOne({
      where: { slug: tenantSlug },
    });
    if (existingTenant) {
      throw new ConflictException(
        'Tenant slug already exists. Please choose a different tenant name.',
      );
    }

    // Check if user already exists in this tenant slug namespace
    // Since unique constraint is (tenantId, email), we will check user overall first (emails must be unique within same tenant)
    // (We also check if email exists in database overall or just inside tenant context)
    // To keep it simple, we can allow email to exist across different tenants but not same tenant.

    const passwordHash = await bcrypt.hash(password, 12);
    const tenantId = uuidv4();
    const userId = uuidv4();

    await this.dataSource.transaction(async (manager) => {
      const tenant = new Tenant();
      tenant.id = tenantId;
      tenant.name = tenantName;
      tenant.slug = tenantSlug;
      tenant.plan = 'free';
      tenant.maxQueues = 10;
      tenant.maxJobsSec = 100;
      tenant.maxWorkers = 20;
      tenant.isActive = true;
      tenant.encryptionKey = crypto.randomBytes(32).toString('hex');
      await manager.save(tenant);

      const user = new User();
      user.id = userId;
      user.tenantId = tenantId;
      user.email = email.toLowerCase();
      user.passwordHash = passwordHash;
      user.role = 'OWNER';
      user.isActive = true;
      await manager.save(user);
    });

    return { userId, tenantId };
  }

  async login(
    dto: LoginDto,
    ipAddress: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const { email, password, tenantSlug } = dto;

    // 1. IP brute force checks
    await this.checkBruteForce(ipAddress);

    // 2. Find Tenant
    const tenant = await this.tenantRepo.findOne({
      where: { slug: tenantSlug },
    });
    if (!tenant || !tenant.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (!tenant.encryptionKey) {
      tenant.encryptionKey = crypto.randomBytes(32).toString('hex');
      await this.tenantRepo.save(tenant);
    }

    // 3. Find User
    const user = await this.userRepo.findOne({
      where: { email: email.toLowerCase(), tenantId: tenant.id },
    });
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    // 4. Lockout check
    if (!user.isActive) {
      throw new UnauthorizedException(
        'Account is deactivated or locked due to excessive failed attempts.',
      );
    }

    // 5. Compare Password
    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      await this.handleFailedAttempt(user);
      throw new UnauthorizedException('Invalid credentials');
    }

    // Clear consecutive failures on success
    const redis = this.redisService.getClient();
    await redis.del(`consecutive-failures:${user.id}`);

    user.lastLogin = new Date();
    await this.userRepo.save(user);

    // 6. Generate Tokens
    return this.generateTokensForUser(user);
  }

  async refresh(
    rawRefreshToken: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const tokenHash = crypto
      .createHash('sha256')
      .update(rawRefreshToken)
      .digest('hex');

    const storedToken = await this.refreshTokenRepo.findOne({
      where: { tokenHash },
      relations: { user: true },
    });

    if (!storedToken) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (storedToken.revoked) {
      // Token reuse detection! Automatically revoke all active refresh tokens for the user as breach countermeasure
      await this.refreshTokenRepo.update(
        { userId: storedToken.userId },
        { revoked: true },
      );
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (storedToken.expiresAt < new Date()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    // Revoke old token
    storedToken.revoked = true;
    await this.refreshTokenRepo.save(storedToken);

    // Issue new pair
    return this.generateTokensForUser(storedToken.user);
  }

  async logout(
    jti: string,
    userId: string,
    remainingSeconds = 900,
  ): Promise<void> {
    const redis = this.redisService.getClient();
    // Add access token's jti to blacklist
    await redis.set(
      `jwt-blacklist:${jti}`,
      '1',
      'EX',
      Math.max(1, remainingSeconds),
    );

    // Revoke user's refresh tokens
    await this.refreshTokenRepo.update({ userId }, { revoked: true });
  }

  private async generateTokensForUser(
    user: User,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const jti = uuidv4();
    const payload: JwtPayload = {
      sub: user.id,
      tenantId: user.tenantId,
      email: user.email,
      role: user.role,
      jti,
    };

    const ttlSeconds = parseInt(
      process.env.JWT_ACCESS_TTL_SECONDS || '900',
      10,
    );
    const accessToken = this.jwtService.sign(payload, {
      expiresIn: `${ttlSeconds}s`,
    });

    // Generate refresh token
    const rawRefreshToken = crypto.randomBytes(32).toString('hex');
    const refreshHash = crypto
      .createHash('sha256')
      .update(rawRefreshToken)
      .digest('hex');

    const refreshTokenEntity = new RefreshToken();
    refreshTokenEntity.id = uuidv4();
    refreshTokenEntity.userId = user.id;
    refreshTokenEntity.tenantId = user.tenantId;
    refreshTokenEntity.tokenHash = refreshHash;

    const daysTtl = parseInt(process.env.JWT_REFRESH_TTL_DAYS || '30', 10);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + daysTtl);
    refreshTokenEntity.expiresAt = expiresAt;
    refreshTokenEntity.revoked = false;

    await this.refreshTokenRepo.save(refreshTokenEntity);

    return {
      accessToken,
      refreshToken: rawRefreshToken,
    };
  }

  private async checkBruteForce(ipAddress: string): Promise<void> {
    const redis = this.redisService.getClient();
    const key = `login-attempts:${ipAddress}`;
    const attempts = await redis.incr(key);

    if (attempts === 1) {
      const loginLimitRpm = parseInt(
        process.env.LOGIN_RATE_LIMIT_PER_IP || '10',
        10,
      );
      await redis.expire(key, 900); // 15 minutes window
    }

    const limit = parseInt(process.env.LOGIN_RATE_LIMIT_PER_IP || '10', 10);
    if (attempts > limit) {
      throw new HttpException(
        'Too many login attempts. Try again in 15 minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async handleFailedAttempt(user: User): Promise<void> {
    const redis = this.redisService.getClient();
    const key = `consecutive-failures:${user.id}`;
    const failures = await redis.incr(key);

    if (failures >= 5) {
      user.isActive = false;
      await this.userRepo.save(user);
      await redis.del(key); // Clear failure count
      throw new UnauthorizedException(
        'Account has been locked due to excessive failed attempts.',
      );
    }
  }
}
