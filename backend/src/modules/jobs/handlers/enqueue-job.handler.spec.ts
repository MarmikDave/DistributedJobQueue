import { Test, TestingModule } from '@nestjs/testing';
jest.mock('uuid', () => ({ v4: () => 'mocked-uuid' }));
import { EnqueueJobCommandHandler } from './enqueue-job.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import { Tenant } from '../../../infrastructure/database/entities/tenant.entity';
import { RateLimitRule } from '../../../infrastructure/database/entities/rate-limit-rule.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { EventBus } from '@nestjs/cqrs';
import {
  HttpException,
  HttpStatus,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { EnqueueJobCommand } from '../commands/enqueue-job.command';
import { EncryptionService } from '../../../infrastructure/auth/encryption.service';

describe('EnqueueJobCommandHandler', () => {
  let handler: EnqueueJobCommandHandler;
  let jobRepo: any;
  let queueRepo: any;
  let tenantRepo: any;
  let rateLimitRuleRepo: any;
  let redisService: any;
  let eventBus: any;

  const mockRedisClient = {
    zadd: jest.fn().mockResolvedValue(1),
    xadd: jest.fn().mockResolvedValue('1-0'),
  };

  beforeEach(async () => {
    jobRepo = {
      count: jest.fn(),
      save: jest.fn(),
    };
    queueRepo = {
      findOne: jest.fn(),
    };
    tenantRepo = {
      findOne: jest.fn(),
    };
    rateLimitRuleRepo = {
      findOne: jest.fn(),
    };
    redisService = {
      getClient: jest.fn().mockReturnValue(mockRedisClient),
      runDedupCheck: jest.fn().mockResolvedValue('NEW'),
      runRateLimit: jest.fn().mockResolvedValue(1),
    };
    eventBus = {
      publish: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EnqueueJobCommandHandler,
        {
          provide: getRepositoryToken(Job),
          useValue: jobRepo,
        },
        {
          provide: getRepositoryToken(Queue),
          useValue: queueRepo,
        },
        {
          provide: getRepositoryToken(Tenant),
          useValue: tenantRepo,
        },
        {
          provide: getRepositoryToken(RateLimitRule),
          useValue: rateLimitRuleRepo,
        },
        {
          provide: RedisService,
          useValue: redisService,
        },
        {
          provide: EventBus,
          useValue: eventBus,
        },
        {
          provide: EncryptionService,
          useValue: {
            encrypt: jest.fn().mockImplementation((payload) => ({
              _isEncrypted: true,
              data: JSON.stringify(payload),
              iv: 'iv',
              authTag: 'tag',
            })),
          },
        },
      ],
    }).compile();

    handler = module.get<EnqueueJobCommandHandler>(EnqueueJobCommandHandler);
    jest.clearAllMocks();
  });

  it('should successfully enqueue a job immediately', async () => {
    const queue = {
      id: 'queue-1',
      tenantId: 'tenant-1',
      name: 'email',
      rateLimitRpm: 100,
      maxRetries: 3,
    };
    const tenant = { id: 'tenant-1', isActive: true };

    queueRepo.findOne.mockResolvedValue(queue);
    tenantRepo.findOne.mockResolvedValue(tenant);
    rateLimitRuleRepo.findOne.mockResolvedValue(null);
    jobRepo.save.mockResolvedValue({});

    const command = new EnqueueJobCommand(
      'tenant-1',
      'queue-1',
      { data: 'test' },
      5,
      0,
      undefined,
      3600,
      'idemp-1',
      3,
    );

    const result = await handler.execute(command);
    expect(result).toBeDefined();
    expect(result.jobId).toBeDefined();
    expect(redisService.runDedupCheck).toHaveBeenCalled();
    expect(redisService.runRateLimit).toHaveBeenCalled();
    expect(jobRepo.save).toHaveBeenCalled();
    expect(mockRedisClient.xadd).toHaveBeenCalled();
    expect(eventBus.publish).toHaveBeenCalled();
  });

  it('should return original jobId if duplicate idempotency key is found', async () => {
    const queue = {
      id: 'queue-1',
      tenantId: 'tenant-1',
      name: 'email',
      maxRetries: 3,
    };
    const tenant = { id: 'tenant-1', isActive: true };

    queueRepo.findOne.mockResolvedValue(queue);
    tenantRepo.findOne.mockResolvedValue(tenant);
    redisService.runDedupCheck.mockResolvedValue('EXISTS:old-job-id-123');

    const command = new EnqueueJobCommand(
      'tenant-1',
      'queue-1',
      { data: 'test' },
      5,
      0,
      undefined,
      3600,
      'idemp-1',
    );

    const result = await handler.execute(command);
    expect(result.jobId).toBe('old-job-id-123');
    expect(jobRepo.save).not.toHaveBeenCalled();
  });

  it('should throw TOO_MANY_REQUESTS if global tenant rate limit exceeded', async () => {
    const queue = { id: 'queue-1', tenantId: 'tenant-1', name: 'email' };
    const tenant = { id: 'tenant-1', isActive: true };
    const tenantRule = { limitCount: 10, windowMs: 60000 };

    queueRepo.findOne.mockResolvedValue(queue);
    tenantRepo.findOne.mockResolvedValue(tenant);
    rateLimitRuleRepo.findOne.mockResolvedValue(tenantRule);
    redisService.runRateLimit.mockResolvedValue(0);

    const command = new EnqueueJobCommand(
      'tenant-1',
      'queue-1',
      { data: 'test' },
      5,
    );

    await expect(handler.execute(command)).rejects.toThrow(
      new HttpException(
        'Tenant global rate limit exceeded',
        HttpStatus.TOO_MANY_REQUESTS,
      ),
    );
  });

  it('should throw TOO_MANY_REQUESTS if queue depth limit reached', async () => {
    const queue = {
      id: 'queue-1',
      tenantId: 'tenant-1',
      name: 'email',
      maxDepth: 50,
    };
    const tenant = { id: 'tenant-1', isActive: true };

    queueRepo.findOne.mockResolvedValue(queue);
    tenantRepo.findOne.mockResolvedValue(tenant);
    jobRepo.count.mockResolvedValue(55);

    const command = new EnqueueJobCommand(
      'tenant-1',
      'queue-1',
      { data: 'test' },
      5,
    );

    await expect(handler.execute(command)).rejects.toThrow(HttpException);
  });

  it('should enqueue a delayed job to Redis ZSET', async () => {
    const queue = { id: 'queue-1', tenantId: 'tenant-1', name: 'email' };
    const tenant = { id: 'tenant-1', isActive: true };

    queueRepo.findOne.mockResolvedValue(queue);
    tenantRepo.findOne.mockResolvedValue(tenant);

    const command = new EnqueueJobCommand(
      'tenant-1',
      'queue-1',
      { data: 'test' },
      5,
      5000,
    );

    const result = await handler.execute(command);
    expect(result).toBeDefined();
    expect(mockRedisClient.zadd).toHaveBeenCalled();
    expect(mockRedisClient.xadd).not.toHaveBeenCalled();
  });

  it('should throw TOO_MANY_REQUESTS if tenant maxJobsSec is exceeded', async () => {
    const queue = { id: 'queue-1', tenantId: 'tenant-1', name: 'email' };
    const tenant = { id: 'tenant-1', isActive: true, maxJobsSec: 100 };

    queueRepo.findOne.mockResolvedValue(queue);
    tenantRepo.findOne.mockResolvedValue(tenant);
    redisService.runRateLimit.mockResolvedValue(0);

    const command = new EnqueueJobCommand(
      'tenant-1',
      'queue-1',
      { data: 'test' },
      5,
    );

    await expect(handler.execute(command)).rejects.toThrow(
      new HttpException(
        'Tenant maximum enqueue rate exceeded (max_jobs_sec)',
        HttpStatus.TOO_MANY_REQUESTS,
      ),
    );
    expect(redisService.runRateLimit).toHaveBeenCalledWith(
      'ratelimit:{tenant-1}:maxJobsSec',
      expect.any(Number),
      1000,
      100,
    );
  });
});
