import { Test, TestingModule } from '@nestjs/testing';
import { WorkerRunner } from './worker.runner';
import { CommandBus } from '@nestjs/cqrs';
import { RedisService } from '../infrastructure/redis/redis.service';
import { HeartbeatService } from './heartbeat.service';
import { JobExecutor } from './job-executor';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Job, JobStatus } from '../infrastructure/database/entities/job.entity';
import { Tenant } from '../infrastructure/database/entities/tenant.entity';
import { EncryptionService } from '../infrastructure/auth/encryption.service';

describe('WorkerRunner', () => {
  let runner: WorkerRunner;
  let commandBus: any;
  let redisService: any;
  let heartbeatService: any;
  let jobExecutor: any;
  let jobRepo: any;
  let tenantRepo: any;

  const mockRedisClient = {
    hget: jest.fn(),
    get: jest.fn(),
    xreadgroup: jest.fn(),
    xack: jest.fn(),
  };

  beforeEach(async () => {
    commandBus = {
      execute: jest.fn().mockResolvedValue({}),
    };
    redisService = {
      getClient: jest.fn().mockReturnValue(mockRedisClient),
    };
    heartbeatService = {
      startHeartbeat: jest.fn(),
      stopHeartbeat: jest.fn(),
    };
    jobExecutor = {
      register: jest.fn(),
      execute: jest.fn().mockResolvedValue({ success: true }),
    };
    jobRepo = {
      findOne: jest.fn(),
      save: jest.fn(),
    };
    tenantRepo = {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 'tenant-1', encryptionKey: 'key' }),
      find: jest.fn().mockResolvedValue([{ id: 'tenant-1', isActive: true }]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WorkerRunner,
        { provide: CommandBus, useValue: commandBus },
        { provide: RedisService, useValue: redisService },
        { provide: HeartbeatService, useValue: heartbeatService },
        { provide: JobExecutor, useValue: jobExecutor },
        { provide: getRepositoryToken(Job), useValue: jobRepo },
        { provide: getRepositoryToken(Tenant), useValue: tenantRepo },
        {
          provide: EncryptionService,
          useValue: {
            decrypt: jest.fn().mockImplementation((payload) => payload),
          },
        },
      ],
    }).compile();

    runner = module.get<WorkerRunner>(WorkerRunner);
    jest.clearAllMocks();
  });

  it('should register handlers on module init', () => {
    runner.onModuleInit();
    expect(jobExecutor.register).toHaveBeenCalledWith(
      'email',
      expect.any(Function),
    );
  });

  it('should successfully run a task from Redis stream', async () => {
    mockRedisClient.hget.mockResolvedValue('ACTIVE');
    mockRedisClient.get.mockResolvedValue(null);

    const mockMsg = [
      'queue:tenant-1:email:normal',
      [['1-0', ['job_id', 'job-abc', 'attempt', '0', 'max_attempts', '3']]],
    ];
    mockRedisClient.xreadgroup.mockResolvedValueOnce([mockMsg]);
    mockRedisClient.xreadgroup.mockResolvedValue(null);

    const dbJob = { id: 'job-abc', payload: { test: 123 }, ttlSeconds: null };
    jobRepo.findOne.mockResolvedValue(dbJob);

    const runPromise = runner.start('worker-abc');

    await new Promise((resolve) => setTimeout(resolve, 300));

    await runner.drain();
    await runner.waitForInFlight();
    await runPromise;

    expect(commandBus.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: 'job-abc',
        workerId: 'worker-abc',
        attemptNum: 1,
      }),
    );
    expect(jobExecutor.execute).toHaveBeenCalledWith('email', dbJob.payload);
  });
});
