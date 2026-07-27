import { Test, TestingModule } from '@nestjs/testing';
import { RetryDLQJobCommandHandler } from './retry-dlq-job.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { DeadLetterJob } from '../../../infrastructure/database/entities/dead-letter-job.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { EventBus } from '@nestjs/cqrs';
import { DataSource } from 'typeorm';
import { NotFoundException } from '@nestjs/common';
import { RetryDLQJobCommand } from '../commands/retry-dlq-job.command';

describe('RetryDLQJobCommandHandler', () => {
  let handler: RetryDLQJobCommandHandler;
  let jobRepo: any;
  let dlqRepo: any;
  let redisService: any;
  let eventBus: any;
  let dataSource: any;

  const mockRedisClient = {
    xadd: jest.fn().mockResolvedValue('12345-0'),
  };

  beforeEach(async () => {
    jobRepo = {
      findOne: jest.fn(),
    };
    dlqRepo = {
      findOne: jest.fn(),
    };
    redisService = {
      getClient: jest.fn().mockReturnValue(mockRedisClient),
    };
    eventBus = {
      publish: jest.fn(),
    };
    dataSource = {
      transaction: jest.fn(async (cb) => cb(dataSource.manager)),
      manager: {
        save: jest.fn().mockResolvedValue({}),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RetryDLQJobCommandHandler,
        {
          provide: getRepositoryToken(Job),
          useValue: jobRepo,
        },
        {
          provide: getRepositoryToken(DeadLetterJob),
          useValue: dlqRepo,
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
          provide: DataSource,
          useValue: dataSource,
        },
      ],
    }).compile();

    handler = module.get<RetryDLQJobCommandHandler>(RetryDLQJobCommandHandler);
    jest.clearAllMocks();
  });

  it('should successfully retry a DLQ job with default payload', async () => {
    const dlqEntry = { id: 'dlq-1', jobId: 'job-1', tenantId: 'tenant-1' };
    const job = {
      id: 'job-1',
      tenantId: 'tenant-1',
      status: JobStatus.DEAD_LETTER,
      priority: 5,
      queueId: 'queue-1',
      queue: { name: 'email' },
      maxAttempts: 3,
      payload: { foo: 'bar' },
    };

    dlqRepo.findOne.mockResolvedValue(dlqEntry);
    jobRepo.findOne.mockResolvedValue(job);

    const command = new RetryDLQJobCommand(
      'tenant-1',
      'job-1',
      undefined,
      'operator-1',
    );

    const result = await handler.execute(command);

    expect(result).toEqual({ jobId: 'job-1' });
    expect(dlqRepo.findOne).toHaveBeenCalledWith({
      where: { jobId: 'job-1', tenantId: 'tenant-1' },
    });
    expect(jobRepo.findOne).toHaveBeenCalledWith({
      where: {
        id: 'job-1',
        tenantId: 'tenant-1',
        status: JobStatus.DEAD_LETTER,
      },
      relations: { queue: true },
    });

    expect(dataSource.transaction).toHaveBeenCalled();
    expect(dataSource.manager.save).toHaveBeenCalledTimes(2);

    expect(mockRedisClient.xadd).toHaveBeenCalledWith(
      'queue:{tenant-1:email}:normal',
      '*',
      'job_id',
      'job-1',
      'queue_id',
      'queue-1',
      'priority',
      '5',
      'attempt',
      '0',
      'max_attempts',
      '3',
      'requeued_from_dlq',
      '1',
      'enqueued_at',
      expect.any(String),
    );

    expect(eventBus.publish).toHaveBeenCalled();
  });

  it('should successfully retry a DLQ job with modified payload', async () => {
    const dlqEntry = { id: 'dlq-1', jobId: 'job-1', tenantId: 'tenant-1' };
    const job = {
      id: 'job-1',
      tenantId: 'tenant-1',
      status: JobStatus.DEAD_LETTER,
      priority: 2,
      queueId: 'queue-1',
      queue: { name: 'email' },
      maxAttempts: 3,
      payload: { foo: 'bar' },
    };

    dlqRepo.findOne.mockResolvedValue(dlqEntry);
    jobRepo.findOne.mockResolvedValue(job);

    const command = new RetryDLQJobCommand(
      'tenant-1',
      'job-1',
      { modified: true },
      'operator-1',
    );

    const result = await handler.execute(command);

    expect(result).toEqual({ jobId: 'job-1' });
    expect(mockRedisClient.xadd).toHaveBeenCalledWith(
      'queue:{tenant-1:email}:high',
      '*',
      'job_id',
      'job-1',
      'queue_id',
      'queue-1',
      'priority',
      '2',
      'attempt',
      '0',
      'max_attempts',
      '3',
      'requeued_from_dlq',
      '1',
      'enqueued_at',
      expect.any(String),
    );
  });

  it('should throw NotFoundException if job not found in DLQ', async () => {
    dlqRepo.findOne.mockResolvedValue(null);

    const command = new RetryDLQJobCommand(
      'tenant-1',
      'job-1',
      undefined,
      'operator-1',
    );

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
  });

  it('should throw NotFoundException if parent job not found in DEAD_LETTER state', async () => {
    const dlqEntry = { id: 'dlq-1', jobId: 'job-1', tenantId: 'tenant-1' };
    dlqRepo.findOne.mockResolvedValue(dlqEntry);
    jobRepo.findOne.mockResolvedValue(null);

    const command = new RetryDLQJobCommand(
      'tenant-1',
      'job-1',
      undefined,
      'operator-1',
    );

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
  });
});
