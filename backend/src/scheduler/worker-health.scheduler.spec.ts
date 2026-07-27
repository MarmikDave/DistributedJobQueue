jest.mock('uuid', () => ({
  v4: () => 'mocked-uuid-123',
}));

import { Test, TestingModule } from '@nestjs/testing';
import { WorkerHealthScheduler } from './worker-health.scheduler';

import { getRepositoryToken } from '@nestjs/typeorm';
import { Tenant } from '../infrastructure/database/entities/tenant.entity';
import {
  Worker,
  WorkerStatus,
} from '../infrastructure/database/entities/worker.entity';
import { Job, JobStatus } from '../infrastructure/database/entities/job.entity';
import { RedisService } from '../infrastructure/redis/redis.service';
import { LeaderElectionService } from './leader-election.service';
import { EventBus } from '@nestjs/cqrs';
import { WorkerStaleEvent } from '../modules/workers/events/worker-events';
import { JobMovedToDLQEvent } from '../modules/jobs/events/job-events';
import { DataSource } from 'typeorm';

describe('WorkerHealthScheduler', () => {
  let scheduler: WorkerHealthScheduler;
  let tenantRepoMock: any;
  let workerRepoMock: any;
  let jobRepoMock: any;
  let redisClientMock: any;
  let redisServiceMock: any;
  let leaderElectionMock: any;
  let eventBusMock: any;

  beforeEach(async () => {
    tenantRepoMock = {
      find: jest.fn(),
    };
    workerRepoMock = {
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    // Mock query runner / manager for transaction support
    const mockManager = {
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };
    jobRepoMock = {
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      manager: {
        transaction: jest.fn().mockImplementation((cb) => cb(mockManager)),
      },
    };

    redisClientMock = {
      status: 'ready',
      scan: jest.fn(),
      hget: jest.fn(),
      xautoclaim: jest.fn(),
      xack: jest.fn(),
      xadd: jest.fn(),
      del: jest.fn(),
      time: jest
        .fn()
        .mockResolvedValue([Math.floor(Date.now() / 1000).toString(), '0']),
    };

    redisServiceMock = {
      getClient: jest.fn().mockReturnValue(redisClientMock),
    };

    leaderElectionMock = {
      amLeader: true,
    };

    eventBusMock = {
      publish: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WorkerHealthScheduler,
        {
          provide: getRepositoryToken(Tenant),
          useValue: tenantRepoMock,
        },
        {
          provide: getRepositoryToken(Worker),
          useValue: workerRepoMock,
        },
        {
          provide: getRepositoryToken(Job),
          useValue: jobRepoMock,
        },
        {
          provide: RedisService,
          useValue: redisServiceMock,
        },
        {
          provide: LeaderElectionService,
          useValue: leaderElectionMock,
        },
        {
          provide: EventBus,
          useValue: eventBusMock,
        },
        {
          provide: DataSource,
          useValue: { isInitialized: true },
        },
      ],
    }).compile();

    scheduler = module.get<WorkerHealthScheduler>(WorkerHealthScheduler);
  });

  it('should be defined', () => {
    expect(scheduler).toBeDefined();
  });

  it('should detect stale workers and reclaim/requeue their jobs', async () => {
    const mockTenant = { id: 'tenant-1', isActive: true };
    tenantRepoMock.find.mockResolvedValue([mockTenant]);

    // Mock Redis scan returning a worker key
    redisClientMock.scan.mockResolvedValue([
      '0',
      ['worker:{tenant-1}:worker-123'],
    ]);

    // Mock last_heartbeat age: 20 seconds ago (stale >15s)
    const staleTime = Date.now() - 20000;
    redisClientMock.hget.mockImplementation(
      async (key: string, field: string) => {
        if (field === 'last_heartbeat') return staleTime.toString();
        if (field === 'queue_names') return JSON.stringify(['email-queue']);
        return null;
      },
    );

    // Mock xautoclaim returning one orphaned message only for the normal tier stream
    // Format: [ nextCursor, [ [messageId, [fields...]] ] ]
    redisClientMock.xautoclaim.mockImplementation(async (streamKey: string) => {
      if (streamKey.endsWith(':normal')) {
        return ['0-0', [['1600000000-0', ['job_id', 'job-abc']]]];
      }
      return ['0-0', []];
    });

    // Mock DB job lookup
    const mockJob = {
      id: 'job-abc',
      tenantId: 'tenant-1',
      status: JobStatus.PROCESSING,
      attemptCount: 1,
      maxAttempts: 3, // Still has attempts remaining (attemptCount + 1 = 2 <= 3)
      priority: 5,
      queueId: 'queue-xyz',
      startedAt: new Date(Date.now() - 5000),
    };
    jobRepoMock.findOne.mockResolvedValue(mockJob);

    await scheduler.checkWorkerHealth();

    // Verify Redis scanning for workers of this tenant
    expect(redisClientMock.scan).toHaveBeenCalledWith(
      '0',
      'MATCH',
      'worker:{tenant-1}:*',
      'COUNT',
      100,
    );

    // Verify worker marked as STALE in MySQL
    expect(workerRepoMock.update).toHaveBeenCalledWith(
      { id: 'worker-123', tenantId: 'tenant-1', status: expect.any(Object) },
      { status: WorkerStatus.STALE },
    );

    // Verify XAUTOCLAIM called to retrieve pending messages
    expect(redisClientMock.xautoclaim).toHaveBeenCalledWith(
      'queue:{tenant-1:email-queue}:high', // high tier
      'workers',
      'recovery-consumer',
      30000,
      '0-0',
      'COUNT',
      10,
    );

    // Verify transaction executes re-queue saving Job entity status QUEUED
    expect(jobRepoMock.manager.transaction).toHaveBeenCalled();

    // Verify re-queued message enqueued to stream
    expect(redisClientMock.xadd).toHaveBeenCalledWith(
      'queue:{tenant-1:email-queue}:normal', // tier normal for priority 5
      '*',
      'job_id',
      'job-abc',
      'queue_id',
      'queue-xyz',
      'priority',
      '5',
      'attempt',
      '1', // kept as 1 (representing the failed attempt, next worker will increment to 2)
      'max_attempts',
      '3',
      'recovered_at',
      expect.any(String),
    );

    // Verify old message is ACKed
    expect(redisClientMock.xack).toHaveBeenCalledWith(
      'queue:{tenant-1:email-queue}:normal',
      'workers',
      '1600000000-0',
    );

    // Verify worker Redis hash deleted
    expect(redisClientMock.del).toHaveBeenCalledWith(
      'worker:{tenant-1}:worker-123',
    );

    // Verify WorkerStaleEvent is published
    expect(eventBusMock.publish).toHaveBeenCalledWith(
      expect.any(WorkerStaleEvent),
    );
  });

  it('should transition job to DLQ if max attempts are exceeded', async () => {
    const mockTenant = { id: 'tenant-1', isActive: true };
    tenantRepoMock.find.mockResolvedValue([mockTenant]);
    redisClientMock.scan.mockResolvedValue([
      '0',
      ['worker:{tenant-1}:worker-123'],
    ]);

    const staleTime = Date.now() - 20000;
    redisClientMock.hget.mockImplementation(
      async (key: string, field: string) => {
        if (field === 'last_heartbeat') return staleTime.toString();
        if (field === 'queue_names') return JSON.stringify(['email-queue']);
        return null;
      },
    );

    // Mock xautoclaim returning one orphaned message only for the normal tier stream
    // Format: [ nextCursor, [ [messageId, [fields...]] ] ]
    redisClientMock.xautoclaim.mockImplementation(async (streamKey: string) => {
      if (streamKey.endsWith(':normal')) {
        return ['0-0', [['1600000000-0', ['job_id', 'job-abc']]]];
      }
      return ['0-0', []];
    });

    // Mock DB job lookup - attempt limit reached: (3 >= 3)
    const mockJob = {
      id: 'job-abc',
      tenantId: 'tenant-1',
      status: JobStatus.PROCESSING,
      attemptCount: 3,
      maxAttempts: 3,
      priority: 5,
      queueId: 'queue-xyz',
      payload: { to: 'user@example.com' },
      startedAt: new Date(Date.now() - 10000),
    };
    jobRepoMock.findOne.mockResolvedValue(mockJob);

    await scheduler.checkWorkerHealth();

    // Verify DLQ stream key XADD
    expect(redisClientMock.xadd).toHaveBeenCalledWith(
      'dlq:{tenant-1:email-queue}',
      '*',
      'job_id',
      'job-abc',
      'queue_id',
      'queue-xyz',
      'error',
      'Worker heartbeat timeout',
      'total_attempts',
      '3',
      'moved_at',
      expect.any(String),
    );

    // Verify old message ACKed
    expect(redisClientMock.xack).toHaveBeenCalledWith(
      'queue:{tenant-1:email-queue}:normal',
      'workers',
      '1600000000-0',
    );

    // Verify JobMovedToDLQEvent is published
    expect(eventBusMock.publish).toHaveBeenCalledWith(
      expect.any(JobMovedToDLQEvent),
    );
  });
});
