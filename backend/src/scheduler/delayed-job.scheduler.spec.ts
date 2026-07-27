import { Test, TestingModule } from '@nestjs/testing';
import { DelayedJobScheduler } from './delayed-job.scheduler';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Tenant } from '../infrastructure/database/entities/tenant.entity';
import { Queue } from '../infrastructure/database/entities/queue.entity';
import { Job, JobStatus } from '../infrastructure/database/entities/job.entity';
import { RedisService } from '../infrastructure/redis/redis.service';
import { LeaderElectionService } from './leader-election.service';
import { MetricsService } from './metrics.service';
import { DataSource } from 'typeorm';

describe('DelayedJobScheduler', () => {
  let scheduler: DelayedJobScheduler;
  let tenantRepoMock: any;
  let queueRepoMock: any;
  let jobRepoMock: any;
  let queryBuilderMock: any;
  let redisClientMock: any;
  let redisServiceMock: any;
  let leaderElectionMock: any;
  let metricsServiceMock: any;

  beforeEach(async () => {
    tenantRepoMock = {
      find: jest.fn(),
    };
    queueRepoMock = {
      find: jest.fn(),
    };
    queryBuilderMock = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    jobRepoMock = {
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilderMock),
    };

    redisClientMock = {
      status: 'ready',
      zrangebyscore: jest.fn(),
      zrem: jest.fn(),
      xadd: jest.fn(),
      zcount: jest.fn(),
      time: jest
        .fn()
        .mockResolvedValue([Math.floor(Date.now() / 1000).toString(), '0']),
    };

    redisServiceMock = {
      getClient: jest.fn().mockReturnValue(redisClientMock),
      runPromoteDelayed: jest.fn().mockResolvedValue([]),
    };

    leaderElectionMock = {
      amLeader: true,
    };

    metricsServiceMock = {
      setSchedulerLag: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DelayedJobScheduler,
        {
          provide: getRepositoryToken(Tenant),
          useValue: tenantRepoMock,
        },
        {
          provide: getRepositoryToken(Queue),
          useValue: queueRepoMock,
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
          provide: MetricsService,
          useValue: metricsServiceMock,
        },
        {
          provide: DataSource,
          useValue: { isInitialized: true },
        },
      ],
    }).compile();

    scheduler = module.get<DelayedJobScheduler>(DelayedJobScheduler);
  });

  it('should be defined', () => {
    expect(scheduler).toBeDefined();
  });

  it('should do nothing if not the leader', async () => {
    leaderElectionMock.amLeader = false;

    await scheduler.promoteDelayedJobs();

    expect(tenantRepoMock.find).not.toHaveBeenCalled();
  });

  it('should scan queues and promote ready delayed jobs', async () => {
    leaderElectionMock.amLeader = true;

    const mockTenant = { id: 'tenant-1', isActive: true };
    const mockQueue = {
      id: 'queue-1',
      name: 'email-queue',
      tenantId: 'tenant-1',
    };

    tenantRepoMock.find.mockResolvedValue([mockTenant]);
    queueRepoMock.find.mockResolvedValue([mockQueue]);

    // Mock Redis runPromoteDelayed returning one ready job ID
    redisServiceMock.runPromoteDelayed.mockResolvedValue(['job-123']);

    // Mock MySQL job entity
    const mockJob = {
      id: 'job-123',
      tenantId: 'tenant-1',
      priority: 3, // High priority (<=3)
      status: JobStatus.DELAYED,
      attemptCount: 0,
      maxAttempts: 3,
      createdAt: new Date(),
      ttlSeconds: null,
    };

    queryBuilderMock.getMany.mockResolvedValue([mockJob]);
    redisClientMock.zcount.mockResolvedValue(0);

    await scheduler.promoteDelayedJobs();

    // Verify Redis runPromoteDelayed checked delayed queue
    expect(redisServiceMock.runPromoteDelayed).toHaveBeenCalledWith(
      'delayed:{tenant-1:email-queue}',
      'queue:{tenant-1:email-queue}',
      expect.any(Number),
      100,
    );

    // Verify batch update called in MySQL
    expect(queryBuilderMock.update).toHaveBeenCalled();
    expect(queryBuilderMock.execute).toHaveBeenCalled();
  });
});
