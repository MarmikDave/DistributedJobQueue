import { Test, TestingModule } from '@nestjs/testing';
jest.mock('uuid', () => ({ v4: () => 'mocked-uuid' }));
import { FailJobCommandHandler } from './fail-job.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { EventBus } from '@nestjs/cqrs';
import { NotFoundException } from '@nestjs/common';
import { FailJobCommand } from '../commands/fail-job.command';

describe('FailJobCommandHandler', () => {
  let handler: FailJobCommandHandler;
  let jobRepo: any;
  let redisService: any;
  let eventBus: any;

  const mockRedisClient = {
    zadd: jest.fn().mockResolvedValue(1),
    xadd: jest.fn().mockResolvedValue('1-0'),
    xack: jest.fn().mockResolvedValue(1),
  };

  beforeEach(async () => {
    jobRepo = {
      findOne: jest.fn(),
      manager: {
        transaction: jest.fn(),
      },
    };
    redisService = {
      getClient: jest.fn().mockReturnValue(mockRedisClient),
    };
    eventBus = {
      publish: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FailJobCommandHandler,
        {
          provide: getRepositoryToken(Job),
          useValue: jobRepo,
        },
        {
          provide: RedisService,
          useValue: redisService,
        },
        {
          provide: EventBus,
          useValue: eventBus,
        },
      ],
    }).compile();

    handler = module.get<FailJobCommandHandler>(FailJobCommandHandler);
    jest.clearAllMocks();
  });

  it('should schedule retry if attempts are not exhausted', async () => {
    const job = {
      id: 'job-1',
      tenantId: 'tenant-1',
      attemptCount: 0,
      maxAttempts: 3,
      startedAt: new Date(),
      queue: {
        id: 'queue-1',
        name: 'email',
        backoffBaseMs: 1000,
        backoffMaxMs: 10000,
        backoffType: 'exponential',
      },
    };
    jobRepo.findOne.mockResolvedValue(job);

    const manager = {
      save: jest.fn().mockResolvedValue({}),
    };
    jobRepo.manager.transaction = jest.fn(async (cb) => cb(manager));

    const command = new FailJobCommand(
      'tenant-1',
      'job-1',
      'worker-1',
      '12345-0',
      'high',
      'email',
      new Error('Test failure'),
      120,
    );

    await expect(handler.execute(command)).resolves.not.toThrow();

    expect(jobRepo.findOne).toHaveBeenCalled();
    expect(manager.save).toHaveBeenCalledTimes(2);
    expect(mockRedisClient.zadd).toHaveBeenCalled();
    expect(mockRedisClient.xack).toHaveBeenCalled();
    expect(eventBus.publish).toHaveBeenCalled();
  });

  it('should move job to DLQ if attempts are exhausted', async () => {
    const job = {
      id: 'job-1',
      tenantId: 'tenant-1',
      attemptCount: 3,
      maxAttempts: 3,
      startedAt: new Date(),
      payload: { test: 'payload' },
      queue: {
        id: 'queue-1',
        name: 'email',
      },
    };
    jobRepo.findOne.mockResolvedValue(job);

    const manager = {
      save: jest.fn().mockResolvedValue({}),
    };
    jobRepo.manager.transaction = jest.fn(async (cb) => cb(manager));

    const command = new FailJobCommand(
      'tenant-1',
      'job-1',
      'worker-1',
      '12345-0',
      'high',
      'email',
      new Error('Test failure'),
      120,
    );

    await expect(handler.execute(command)).resolves.not.toThrow();

    expect(jobRepo.findOne).toHaveBeenCalled();
    expect(manager.save).toHaveBeenCalledTimes(3);
    expect(mockRedisClient.xadd).toHaveBeenCalled();
    expect(mockRedisClient.xack).toHaveBeenCalled();
    expect(eventBus.publish).toHaveBeenCalled();
  });

  it('should throw NotFoundException if job is not found', async () => {
    jobRepo.findOne.mockResolvedValue(null);

    const command = new FailJobCommand(
      'tenant-1',
      'job-1',
      'worker-1',
      '12345-0',
      'high',
      'email',
      new Error('Test failure'),
      120,
    );

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
  });
});
