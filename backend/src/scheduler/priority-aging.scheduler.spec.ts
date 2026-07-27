import { Test, TestingModule } from '@nestjs/testing';
import { PriorityAgingScheduler } from './priority-aging.scheduler';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Job, JobStatus } from '../infrastructure/database/entities/job.entity';
import { Queue } from '../infrastructure/database/entities/queue.entity';
import { RedisService } from '../infrastructure/redis/redis.service';
import { LeaderElectionService } from './leader-election.service';
import { MoreThanOrEqual, LessThan } from 'typeorm';

describe('PriorityAgingScheduler', () => {
  let scheduler: PriorityAgingScheduler;
  let jobRepoMock: any;
  let queueRepoMock: any;
  let redisServiceMock: any;
  let redisClientMock: any;
  let leaderElectionMock: any;

  beforeEach(async () => {
    jobRepoMock = {
      find: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    queueRepoMock = {
      findOne: jest.fn().mockResolvedValue({ id: 'queue-1', name: 'email' }),
    };

    redisClientMock = {
      xrange: jest.fn().mockResolvedValue([]),
      xdel: jest.fn(),
      xadd: jest.fn(),
    };

    redisServiceMock = {
      getClient: jest.fn().mockReturnValue(redisClientMock),
    };

    leaderElectionMock = {
      amLeader: true,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PriorityAgingScheduler,
        {
          provide: getRepositoryToken(Job),
          useValue: jobRepoMock,
        },
        {
          provide: getRepositoryToken(Queue),
          useValue: queueRepoMock,
        },
        {
          provide: RedisService,
          useValue: redisServiceMock,
        },
        {
          provide: LeaderElectionService,
          useValue: leaderElectionMock,
        },
      ],
    }).compile();

    scheduler = module.get<PriorityAgingScheduler>(PriorityAgingScheduler);
  });

  it('should be defined', () => {
    expect(scheduler).toBeDefined();
  });

  it('should promote waiting low priority jobs to higher priority', async () => {
    const mockJobs = [
      {
        id: 'job-1',
        priority: 10,
        status: JobStatus.QUEUED,
        createdAt: new Date(Date.now() - 70000),
      },
      {
        id: 'job-2',
        priority: 8,
        status: JobStatus.QUEUED,
        createdAt: new Date(Date.now() - 80000),
      },
    ];

    jobRepoMock.find.mockResolvedValue(mockJobs);

    await scheduler.promoteAgingJobs();

    // Verify it queries DB with correct thresholds
    expect(jobRepoMock.find).toHaveBeenCalledWith({
      where: {
        status: JobStatus.QUEUED,
        priority: MoreThanOrEqual(8),
        createdAt: LessThan(expect.any(Date)),
      },
      take: 100,
    });

    // Verify priorities updated (subtract 3)
    expect(jobRepoMock.update).toHaveBeenCalledWith('job-1', { priority: 7 });
    expect(jobRepoMock.update).toHaveBeenCalledWith('job-2', { priority: 5 });
  });

  it('should clamp priority promotion at minimum of 1', async () => {
    const mockJobs = [
      {
        id: 'job-1',
        priority: 2,
        status: JobStatus.QUEUED,
        createdAt: new Date(Date.now() - 70000),
      },
    ];
    jobRepoMock.find.mockResolvedValue(mockJobs);

    await scheduler.promoteAgingJobs();

    // priority 2 promoted by 3 would be -1, but clamped to 1
    expect(jobRepoMock.update).toHaveBeenCalledWith('job-1', { priority: 1 });
  });
});
