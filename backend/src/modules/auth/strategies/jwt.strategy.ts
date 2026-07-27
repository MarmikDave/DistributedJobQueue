import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { getOrGenerateKeys } from '../../../infrastructure/auth/keys.util';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../../infrastructure/database/entities/user.entity';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly redisService: RedisService,
  ) {
    const keys = getOrGenerateKeys();
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: keys.publicKey,
      algorithms: ['RS256'],
    });
  }

  async validate(payload: any) {
    const redis = this.redisService.getClient();

    // Check if token has been blacklisted (logged out)
    const blacklisted = await redis.get(`jwt-blacklist:${payload.jti}`);
    if (blacklisted) {
      throw new UnauthorizedException('Token has been revoked');
    }

    // Check if machine/worker token
    if (payload.type === 'WORKER') {
      return {
        id: payload.sub,
        tenantId: payload.tenantId,
        type: 'WORKER',
      };
    }

    // Load user to check status
    const user = await this.userRepo.findOne({
      where: { id: payload.sub, tenantId: payload.tenantId },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User is inactive or locked');
    }

    return {
      sub: user.id, // match payload sub
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      role: user.role,
      jti: payload.jti,
      exp: payload.exp,
    };
  }
}
