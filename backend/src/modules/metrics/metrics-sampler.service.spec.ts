import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DataSource } from 'typeorm';
import { MetricsSamplerService } from './metrics-sampler.service';
import { Tenant } from '../../infrastructure/database/entities/tenant.entity';
import { Queue } from '../../infrastructure/database/entities/queue.entity';
import { DeadLetterJob } from '../../infrastructure/database/entities/dead-letter-job.entity';
import { Worker } from '../../infrastructure/database/entities/worker.entity';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { Gauge } from 'prom-client';

describe('MetricsSamplerService', () => {
  let service: MetricsSamplerService;
  let tenantRepoMock: jest.Mocked<Repository<Tenant>>;
  let queueRepoMock: jest.Mocked<Repository<Queue>>;
  let dlqRepoMock: jest.Mocked<Repository<DeadLetterJob>>;
  let workerRepoMock: jest.Mocked<Repository<Worker>>;
  let redisServiceMock: any;
  let dataSourceMock: any;
  let redisClientMock: any;

  let workerQueryBuilderMock: any;
  let queueQueryBuilderMock: any;
  let dlqQueryBuilderMock: any;

  const streamLengthGaugeMock = { set: jest.fn() } as unknown as jest.Mocked<
    Gauge<string>
  >;
  const pelSizeGaugeMock = { set: jest.fn() } as unknown as jest.Mocked<
    Gauge<string>
  >;
  const dlqDepthGaugeMock = { set: jest.fn() } as unknown as jest.Mocked<
    Gauge<string>
  >;
  const dbPoolActiveMock = { set: jest.fn() } as unknown as jest.Mocked<
    Gauge<string>
  >;
  const dbPoolIdleMock = { set: jest.fn() } as unknown as jest.Mocked<
    Gauge<string>
  >;
  const dbPoolWaitingMock = { set: jest.fn() } as unknown as jest.Mocked<
    Gauge<string>
  >;
  const workerRegisteredCountMock = {
    set: jest.fn(),
  } as unknown as jest.Mocked<Gauge<string>>;

  beforeEach(async () => {
    redisClientMock = {
      status: 'ready',
      xlen: jest.fn().mockResolvedValue(15),
      xpending: jest.fn().mockResolvedValue(['5', 'min-id', 'max-id', []]),
    };

    redisServiceMock = {
      getClient: jest.fn().mockReturnValue(redisClientMock),
    };

    dataSourceMock = {
      isInitialized: true,
      driver: {
        pool: {
          _allConnections: { length: 5 },
          _freeConnections: { length: 2 },
          _connectionQueue: { length: 0 },
        },
      },
      query: jest.fn().mockResolvedValue([]),
    };

    tenantRepoMock = {
      find: jest.fn().mockResolvedValue([{ id: 'tenant-1', isActive: true }]),
    } as any;

    workerQueryBuilderMock = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest
        .fn()
        .mockResolvedValue([{ tenantId: 'tenant-1', count: '2' }]),
    };

    workerRepoMock = {
      createQueryBuilder: jest.fn().mockReturnValue(workerQueryBuilderMock),
    } as any;

    queueQueryBuilderMock = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest
        .fn()
        .mockResolvedValue([
          { id: 'queue-1', name: 'my-queue', tenantId: 'tenant-1' },
        ]),
    };

    queueRepoMock = {
      createQueryBuilder: jest.fn().mockReturnValue(queueQueryBuilderMock),
    } as any;

    dlqQueryBuilderMock = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      addGroupBy: jest.fn().mockReturnThis(),
      getRawMany: jest
        .fn()
        .mockResolvedValue([
          { tenantId: 'tenant-1', queueId: 'queue-1', count: '3' },
        ]),
    };

    dlqRepoMock = {
      createQueryBuilder: jest.fn().mockReturnValue(dlqQueryBuilderMock),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MetricsSamplerService,
        {
          provide: getRepositoryToken(Tenant),
          useValue: tenantRepoMock,
        },
        {
          provide: getRepositoryToken(Queue),
          useValue: queueRepoMock,
        },
        {
          provide: getRepositoryToken(DeadLetterJob),
          useValue: dlqRepoMock,
        },
        {
          provide: getRepositoryToken(Worker),
          useValue: workerRepoMock,
        },
        {
          provide: RedisService,
          useValue: redisServiceMock,
        },
        {
          provide: DataSource,
          useValue: dataSourceMock,
        },
        {
          provide: 'PROM_METRIC_REDIS_STREAM_LENGTH',
          useValue: streamLengthGaugeMock,
        },
        {
          provide: 'PROM_METRIC_REDIS_PEL_SIZE',
          useValue: pelSizeGaugeMock,
        },
        {
          provide: 'PROM_METRIC_DLQ_DEPTH',
          useValue: dlqDepthGaugeMock,
        },
        {
          provide: 'PROM_METRIC_DB_POOL_ACTIVE_CONNECTIONS',
          useValue: dbPoolActiveMock,
        },
        {
          provide: 'PROM_METRIC_DB_POOL_IDLE_CONNECTIONS',
          useValue: dbPoolIdleMock,
        },
        {
          provide: 'PROM_METRIC_DB_POOL_WAITING_CONNECTIONS',
          useValue: dbPoolWaitingMock,
        },
        {
          provide: 'PROM_METRIC_WORKER_REGISTERED_COUNT',
          useValue: workerRegisteredCountMock,
        },
      ],
    }).compile();

    service = module.get<MetricsSamplerService>(MetricsSamplerService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should sample metrics correctly on each tick', async () => {
    await service.sampleMetrics();

    // Verify database queries were called via QueryBuilder/find
    expect(tenantRepoMock.find).toHaveBeenCalled();
    expect(workerRepoMock.createQueryBuilder).toHaveBeenCalledWith('worker');
    expect(queueRepoMock.createQueryBuilder).toHaveBeenCalledWith('queue');
    expect(dlqRepoMock.createQueryBuilder).toHaveBeenCalledWith('dlq');

    // Verify metrics gauges were set
    expect(workerRegisteredCountMock.set).toHaveBeenCalledWith(
      { tenant: 'tenant-1' },
      2,
    );
    expect(dlqDepthGaugeMock.set).toHaveBeenCalledWith(
      { tenant: 'tenant-1', queue: 'my-queue' },
      3,
    );

    // Verify redis calls were made and gauges set for all tiers
    expect(redisClientMock.xlen).toHaveBeenCalledTimes(3); // high, normal, low
    expect(redisClientMock.xpending).toHaveBeenCalledTimes(3);

    expect(streamLengthGaugeMock.set).toHaveBeenCalledWith(
      { tenant: 'tenant-1', queue_name: 'my-queue', tier: 'high' },
      15,
    );
    expect(pelSizeGaugeMock.set).toHaveBeenCalledWith(
      { tenant: 'tenant-1', queue_name: 'my-queue', tier: 'high' },
      5,
    );

    // Verify DB pool gauges were set
    expect(dbPoolActiveMock.set).toHaveBeenCalledWith(3); // 5 total - 2 free
    expect(dbPoolIdleMock.set).toHaveBeenCalledWith(2);
    expect(dbPoolWaitingMock.set).toHaveBeenCalledWith(0);
  });
});
