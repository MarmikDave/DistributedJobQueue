import { Test, TestingModule } from '@nestjs/testing';
import { GetQueueMetricsHandler } from './get-queue-metrics.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import { JobAttempt } from '../../../infrastructure/database/entities/job-attempt.entity';
import { Worker, WorkerStatus } from '../../../infrastructure/database/entities/worker.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException } from '@nestjs/common';
import { GetQueueMetricsQuery } from '../queries/get-queue-metrics.query';

describe('GetQueueMetricsHandler', () => {
  let handler: GetQueueMetricsHandler;
  let queueRepo: any;
  let jobAttemptRepo: any;
  let workerRepo: any;
  let redisService: any;

  const mockRedisClient = {
    xlen: jest.fn(),
  };

  beforeEach(async () => {
    queueRepo = {
      findOne: jest.fn(),
    };
    jobAttemptRepo = {
      count: jest.fn(),
    };
    workerRepo = {
      find: jest.fn(),
    };
    redisService = {
      getClient: jest.fn().mockReturnValue(mockRedisClient),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GetQueueMetricsHandler,
        {
          provide: getRepositoryToken(Queue),
          useValue: queueRepo,
        },
        {
          provide: getRepositoryToken(JobAttempt),
          useValue: jobAttemptRepo,
        },
        {
          provide: getRepositoryToken(Worker),
          useValue: workerRepo,
        },
        {
          provide: RedisService,
          useValue: redisService,
        },
      ],
    }).compile();

    handler = module.get<GetQueueMetricsHandler>(GetQueueMetricsHandler);
    jest.clearAllMocks();
  });

  it('should successfully return queue metrics with active workers count and throughput stats', async () => {
    const queue = { id: 'queue-1', name: 'email-queue', paused: false, deletedAt: null };
    queueRepo.findOne.mockResolvedValue(queue);

    // Mock Redis stream lengths
    mockRedisClient.xlen.mockImplementation((key: string) => {
      if (key.includes('high')) return Promise.resolve(2);
      if (key.includes('normal')) return Promise.resolve(5);
      if (key.includes('low')) return Promise.resolve(1);
      if (key.includes('dlq')) return Promise.resolve(3);
      return Promise.resolve(0);
    });

    // Mock MySQL counts
    jobAttemptRepo.count.mockImplementation((options: any) => {
      if (options.where.status === 'COMPLETED') return Promise.resolve(60);
      if (options.where.status === 'FAILED') return Promise.resolve(10);
      return Promise.resolve(0);
    });

    // Mock active workers
    const activeWorkers = [
      { id: 'worker-1', tenantId: 'tenant-1', status: WorkerStatus.ACTIVE, queueNames: ['email-queue', 'sms-queue'] },
      { id: 'worker-2', tenantId: 'tenant-1', status: WorkerStatus.ACTIVE, queueNames: ['other-queue'] },
    ];
    workerRepo.find.mockResolvedValue(activeWorkers);

    const query = new GetQueueMetricsQuery('tenant-1', 'queue-1', '1h');
    const result = await handler.execute(query);

    expect(result).toEqual({
      queueId: 'queue-1',
      queueName: 'email-queue',
      depth: {
        high: 2,
        normal: 5,
        low: 1,
        total: 8,
      },
      dlqDepth: 3,
      throughput: {
        completedPerSec: 60 / 3600,
        failedPerSec: 10 / 3600,
      },
      throughputRate: 60 / 3600,
      errorRate: (10 / 3600) / ((60 / 3600) + (10 / 3600)),
      activeWorkers: 1, // only worker-1 has 'email-queue'
      processedCount: 60,
      failedCount: 10,
      paused: false,
      deletedAt: null,
    });

    expect(queueRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'queue-1', tenantId: 'tenant-1', deletedAt: expect.anything() },
    });
    expect(workerRepo.find).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', status: WorkerStatus.ACTIVE },
    });
  });

  it('should throw NotFoundException if queue does not exist', async () => {
    queueRepo.findOne.mockResolvedValue(null);
    const query = new GetQueueMetricsQuery('tenant-1', 'queue-1', '1h');

    await expect(handler.execute(query)).rejects.toThrow(NotFoundException);
  });
});
