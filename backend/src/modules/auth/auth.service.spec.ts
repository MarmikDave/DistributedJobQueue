jest.mock('uuid', () => ({ v4: () => 'mocked-uuid' }));
import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { User } from '../../infrastructure/database/entities/user.entity';
import { Tenant } from '../../infrastructure/database/entities/tenant.entity';
import { RefreshToken } from '../../infrastructure/database/entities/refresh-token.entity';
import { UnauthorizedException, ConflictException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

describe('AuthService', () => {
  let service: AuthService;
  let userRepo: any;
  let tenantRepo: any;
  let refreshTokenRepo: any;
  let jwtService: any;
  let redisService: any;
  let dataSource: any;

  const mockRedisClient = {
    incr: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(1),
    del: jest.fn().mockResolvedValue(1),
    set: jest.fn().mockResolvedValue('OK'),
  };

  beforeEach(async () => {
    userRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
    };
    tenantRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
    };
    refreshTokenRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
      update: jest.fn(),
    };
    jwtService = {
      sign: jest.fn().mockReturnValue('mock-jwt-token'),
    };
    redisService = {
      getClient: jest.fn().mockReturnValue(mockRedisClient),
    };
    dataSource = {
      transaction: jest.fn(async (cb) => cb(dataSource.manager)),
      manager: {
        save: jest.fn().mockResolvedValue({}),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getRepositoryToken(User), useValue: userRepo },
        { provide: getRepositoryToken(Tenant), useValue: tenantRepo },
        {
          provide: getRepositoryToken(RefreshToken),
          useValue: refreshTokenRepo,
        },
        { provide: JwtService, useValue: jwtService },
        { provide: RedisService, useValue: redisService },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    jest.clearAllMocks();
  });

  describe('register', () => {
    it('should register tenant and user successfully', async () => {
      tenantRepo.findOne.mockResolvedValue(null);

      const result = await service.register({
        email: 'test@example.com',
        password: 'Password123!',
        tenantName: 'My Tenant Name',
      });

      expect(result).toHaveProperty('userId');
      expect(result).toHaveProperty('tenantId');
      expect(tenantRepo.findOne).toHaveBeenCalledWith({
        where: { slug: 'my-tenant-name' },
      });
      expect(dataSource.transaction).toHaveBeenCalled();
    });

    it('should throw ConflictException if slug already exists', async () => {
      tenantRepo.findOne.mockResolvedValue({ id: 'tenant-1' });

      await expect(
        service.register({
          email: 'test@example.com',
          password: 'Password123!',
          tenantName: 'My Tenant Name',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('should throw UnauthorizedException if tenant not found', async () => {
      tenantRepo.findOne.mockResolvedValue(null);

      await expect(
        service.login(
          {
            email: 'test@example.com',
            password: 'Password123!',
            tenantSlug: 'slug-1',
          },
          '127.0.0.1',
        ),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException if password incorrect', async () => {
      const user = {
        id: 'user-1',
        tenantId: 'tenant-1',
        email: 'test@example.com',
        passwordHash: await bcrypt.hash('CorrectPassword!', 12),
        isActive: true,
      };
      tenantRepo.findOne.mockResolvedValue({ id: 'tenant-1', isActive: true });
      userRepo.findOne.mockResolvedValue(user);

      mockRedisClient.incr.mockResolvedValueOnce(1); // IP brute check

      await expect(
        service.login(
          {
            email: 'test@example.com',
            password: 'WrongPassword!',
            tenantSlug: 'slug-1',
          },
          '127.0.0.1',
        ),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
