import { Test, TestingModule } from '@nestjs/testing';
import { StreamTrimScheduler } from './stream-trim.scheduler';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Tenant } from '../infrastructure/database/entities/tenant.entity';
import { Queue } from '../infrastructure/database/entities/queue.entity';
import { RedisService } from '../infrastructure/redis/redis.service';
import { LeaderElectionService } from './leader-election.service';
import { DataSource } from 'typeorm';

describe('StreamTrimScheduler', () => {
  let scheduler: StreamTrimScheduler;
  let tenantRepoMock: any;
  let queueRepoMock: any;
  let redisClientMock: any;
  let redisServiceMock: any;
  let leaderElectionMock: any;

  beforeEach(async () => {
    tenantRepoMock = {
      find: jest.fn(),
    };
    queueRepoMock = {
      find: jest.fn(),
    };

    redisClientMock = {
      status: 'ready',
      xtrim: jest.fn(),
    };

    redisServiceMock = {
      getClient: jest.fn().mockReturnValue(redisClientMock),
    };

    leaderElectionMock = {
      amLeader: true,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StreamTrimScheduler,
        {
          provide: getRepositoryToken(Tenant),
          useValue: tenantRepoMock,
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
        {
          provide: DataSource,
          useValue: { isInitialized: true },
        },
      ],
    }).compile();

    scheduler = module.get<StreamTrimScheduler>(StreamTrimScheduler);
  });

  it('should be defined', () => {
    expect(scheduler).toBeDefined();
  });

  it('should fetch active tenants/queues and call XTRIM on streams', async () => {
    const mockTenant = { id: 'tenant-1', isActive: true };
    const mockQueue = {
      id: 'queue-1',
      name: 'email-queue',
      tenantId: 'tenant-1',
    };

    tenantRepoMock.find.mockResolvedValue([mockTenant]);
    queueRepoMock.find.mockResolvedValue([mockQueue]);

    await scheduler.trimStreams();

    expect(tenantRepoMock.find).toHaveBeenCalledWith({
      where: { isActive: true },
    });
    expect(queueRepoMock.find).toHaveBeenCalled();

    // Verify xtrim is called for low, normal, high streams
    expect(redisClientMock.xtrim).toHaveBeenCalledWith(
      'queue:{tenant-1:email-queue}:high',
      'MAXLEN',
      '~',
      10000,
    );
    expect(redisClientMock.xtrim).toHaveBeenCalledWith(
      'queue:{tenant-1:email-queue}:normal',
      'MAXLEN',
      '~',
      10000,
    );
    expect(redisClientMock.xtrim).toHaveBeenCalledWith(
      'queue:{tenant-1:email-queue}:low',
      'MAXLEN',
      '~',
      10000,
    );

    // Verify xtrim is called for DLQ
    expect(redisClientMock.xtrim).toHaveBeenCalledWith(
      'dlq:{tenant-1:email-queue}',
      'MAXLEN',
      '~',
      10000,
    );
  });
});
