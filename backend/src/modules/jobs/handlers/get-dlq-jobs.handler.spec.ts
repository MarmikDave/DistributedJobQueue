import { Test, TestingModule } from '@nestjs/testing';
import { GetDLQJobsQueryHandler } from './get-dlq-jobs.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DeadLetterJob } from '../../../infrastructure/database/entities/dead-letter-job.entity';
import { GetDLQJobsQuery } from '../queries/get-dlq-jobs.query';
import { Tenant } from '../../../infrastructure/database/entities/tenant.entity';
import { EncryptionService } from '../../../infrastructure/auth/encryption.service';

describe('GetDLQJobsQueryHandler', () => {
  let handler: GetDLQJobsQueryHandler;
  let dlqRepo: any;
  let tenantRepo: any;
  let mockQueryBuilder: any;

  beforeEach(async () => {
    mockQueryBuilder = {
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    };

    dlqRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
    };
    tenantRepo = {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 'tenant-1', encryptionKey: 'key' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GetDLQJobsQueryHandler,
        {
          provide: getRepositoryToken(DeadLetterJob),
          useValue: dlqRepo,
        },
        {
          provide: getRepositoryToken(Tenant),
          useValue: tenantRepo,
        },
        {
          provide: EncryptionService,
          useValue: {
            decrypt: jest.fn().mockImplementation((payload) => payload),
          },
        },
      ],
    }).compile();

    handler = module.get<GetDLQJobsQueryHandler>(GetDLQJobsQueryHandler);
    jest.clearAllMocks();
  });

  it('should successfully get DLQ jobs with default pagination', async () => {
    const mockItems = [
      {
        id: 'dlq-1',
        jobId: 'job-1',
        payload: { x: 1 },
        lastError: 'failed task',
        totalAttempts: 3,
        movedAt: new Date(),
        requeuedAt: null,
        requeuedBy: null,
      },
    ];
    mockQueryBuilder.getManyAndCount.mockResolvedValue([mockItems, 1]);

    const query = new GetDLQJobsQuery('tenant-1', undefined, {});
    const result = await handler.execute(query);

    expect(result).toEqual({
      items: [
        {
          dlqId: 'dlq-1',
          jobId: 'job-1',
          payload: { x: 1 },
          lastError: 'failed task',
          totalAttempts: 3,
          movedAt: mockItems[0].movedAt,
          requeuedAt: null,
          requeuedBy: null,
        },
      ],
      total: 1,
      page: 1,
      limit: 50,
    });

    expect(dlqRepo.createQueryBuilder).toHaveBeenCalledWith('d');
    expect(mockQueryBuilder.where).toHaveBeenCalledWith(
      'd.tenantId = :tenantId',
      { tenantId: 'tenant-1' },
    );
    expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith('d.movedAt', 'DESC');
    expect(mockQueryBuilder.skip).toHaveBeenCalledWith(0);
    expect(mockQueryBuilder.take).toHaveBeenCalledWith(50);
  });

  it('should apply optional filters and search terms', async () => {
    mockQueryBuilder.getManyAndCount.mockResolvedValue([[], 0]);

    const query = new GetDLQJobsQuery('tenant-1', 'queue-123', {
      errorSearch: 'timeout',
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-02T00:00:00.000Z',
      page: 2,
      limit: 10,
    });

    await handler.execute(query);

    expect(mockQueryBuilder.skip).toHaveBeenCalledWith(10);
    expect(mockQueryBuilder.take).toHaveBeenCalledWith(10);
    expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
      'd.queueId = :queueId',
      { queueId: 'queue-123' },
    );
    expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
      'd.movedAt >= :from',
      { from: new Date('2026-01-01T00:00:00.000Z') },
    );
    expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith('d.movedAt <= :to', {
      to: new Date('2026-01-02T00:00:00.000Z'),
    });
    expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
      'd.lastError LIKE :errorSearch',
      { errorSearch: '%timeout%' },
    );
  });
});
