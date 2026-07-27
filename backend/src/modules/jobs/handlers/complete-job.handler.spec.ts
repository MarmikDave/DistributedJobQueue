import { Test, TestingModule } from '@nestjs/testing';
jest.mock('uuid', () => ({ v4: () => 'mocked-uuid' }));
import { CompleteJobCommandHandler } from './complete-job.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { EventBus } from '@nestjs/cqrs';
import { NotFoundException } from '@nestjs/common';
import { CompleteJobCommand } from '../commands/complete-job.command';

describe('CompleteJobCommandHandler', () => {
  let handler: CompleteJobCommandHandler;
  let jobRepo: any;
  let redisService: any;
  let eventBus: any;

  const mockRedisClient = {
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
        CompleteJobCommandHandler,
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

    handler = module.get<CompleteJobCommandHandler>(CompleteJobCommandHandler);
    jest.clearAllMocks();
  });

  it('should successfully complete a job, record attempt and send XACK', async () => {
    const job = {
      id: 'job-1',
      tenantId: 'tenant-1',
      attemptCount: 1,
      startedAt: new Date(),
      queueId: 'queue-xyz',
      createdAt: new Date(),
    };
    const manager = {
      findOne: jest.fn().mockResolvedValue(job),
      save: jest.fn().mockResolvedValue({}),
    };
    jobRepo.manager.transaction = jest.fn(async (cb) => cb(manager));
    jobRepo.findOne.mockResolvedValue(job);

    const command = new CompleteJobCommand(
      'tenant-1',
      'job-1',
      'worker-1',
      '12345-0',
      'high',
      'email',
      { success: true },
      120,
    );

    await expect(handler.execute(command)).resolves.not.toThrow();

    expect(manager.findOne).toHaveBeenCalled();
    expect(manager.save).toHaveBeenCalledTimes(2);
    expect(mockRedisClient.xack).toHaveBeenCalledWith(
      'queue:{tenant-1:email}:high',
      'workers',
      '12345-0',
    );
    expect(eventBus.publish).toHaveBeenCalled();
  });

  it('should throw NotFoundException if job is not found', async () => {
    const manager = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn(),
    };
    jobRepo.manager.transaction = jest.fn(async (cb) => cb(manager));
    jobRepo.findOne.mockResolvedValue(null);

    const command = new CompleteJobCommand(
      'tenant-1',
      'job-1',
      'worker-1',
      '12345-0',
      'high',
      'email',
      { success: true },
      120,
    );

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
  });
});
