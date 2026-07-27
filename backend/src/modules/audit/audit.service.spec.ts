import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuditService } from './audit.service';
import { AuditLog } from '../../infrastructure/database/entities/audit-log.entity';
import { Repository } from 'typeorm';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';

const TENANT_ID = 'tenant-001';

function makeLog(id: string): AuditLog {
  const log = new AuditLog();
  log.id = id;
  log.tenantId = TENANT_ID;
  log.actorId = 'user-001';
  log.actorEmail = 'user@example.com';
  log.action = 'QUEUE_CREATED';
  log.resourceType = 'QUEUE';
  log.resourceId = 'queue-001';
  log.beforeState = null;
  log.afterState = { name: 'my-queue' };
  log.ipAddress = '127.0.0.1';
  log.userAgent = 'jest';
  log.createdAt = new Date();
  return log;
}

describe('AuditService', () => {
  let service: AuditService;
  let repo: jest.Mocked<Repository<AuditLog>>;

  beforeEach(async () => {
    const mockRepo: Partial<jest.Mocked<Repository<AuditLog>>> = {
      findAndCount: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuditService,
        { provide: getRepositoryToken(AuditLog), useValue: mockRepo },
      ],
    }).compile();

    service = module.get<AuditService>(AuditService);
    repo = module.get(getRepositoryToken(AuditLog));
  });

  describe('findAll', () => {
    it('should return paginated audit logs for a tenant', async () => {
      const logs = [makeLog('log-1'), makeLog('log-2')];
      repo.findAndCount.mockResolvedValue([logs, 2]);

      const dto: AuditLogQueryDto = { skip: 0, take: 10 };
      const result = await service.findAll(TENANT_ID, dto);

      expect(result.data).toHaveLength(2);
      expect(result.total).toBe(2);
      expect(result.skip).toBe(0);
      expect(result.take).toBe(10);
      expect(repo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: TENANT_ID },
          order: { createdAt: 'DESC' },
          skip: 0,
          take: 10,
        }),
      );
    });

    it('should apply resourceType filter', async () => {
      repo.findAndCount.mockResolvedValue([[makeLog('log-1')], 1]);

      const dto: AuditLogQueryDto = {
        resourceType: 'QUEUE',
        skip: 0,
        take: 50,
      };
      await service.findAll(TENANT_ID, dto);

      expect(repo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: TENANT_ID,
            resourceType: 'QUEUE',
          }),
        }),
      );
    });

    it('should apply action filter', async () => {
      repo.findAndCount.mockResolvedValue([[], 0]);

      const dto: AuditLogQueryDto = {
        action: 'QUEUE_DELETED',
        skip: 0,
        take: 50,
      };
      await service.findAll(TENANT_ID, dto);

      expect(repo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ action: 'QUEUE_DELETED' }),
        }),
      );
    });

    it('should apply actorId filter', async () => {
      repo.findAndCount.mockResolvedValue([[], 0]);

      const dto: AuditLogQueryDto = { actorId: 'user-001', skip: 0, take: 50 };
      await service.findAll(TENANT_ID, dto);

      expect(repo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ actorId: 'user-001' }),
        }),
      );
    });

    it('should apply date range filter when both from and to are provided', async () => {
      repo.findAndCount.mockResolvedValue([[], 0]);

      const dto: AuditLogQueryDto = {
        from: '2024-01-01T00:00:00Z',
        to: '2024-12-31T23:59:59Z',
        skip: 0,
        take: 50,
      };
      await service.findAll(TENANT_ID, dto);

      const call = repo.findAndCount.mock.calls[0][0] as any;
      expect(call.where.createdAt).toBeDefined();
    });

    it('should return empty data when no logs exist', async () => {
      repo.findAndCount.mockResolvedValue([[], 0]);

      const dto: AuditLogQueryDto = { skip: 0, take: 50 };
      const result = await service.findAll(TENANT_ID, dto);

      expect(result.data).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe('create', () => {
    it('should create and save an audit log entry', async () => {
      const log = makeLog('log-new');
      repo.create.mockReturnValue(log);
      repo.save.mockResolvedValue(log);

      const result = await service.create({
        tenantId: TENANT_ID,
        actorId: 'user-001',
        actorEmail: 'user@example.com',
        action: 'QUEUE_CREATED',
        resourceType: 'QUEUE',
        resourceId: 'queue-001',
      });

      expect(repo.create).toHaveBeenCalled();
      expect(repo.save).toHaveBeenCalledWith(log);
      expect(result.id).toBe('log-new');
    });
  });
});
