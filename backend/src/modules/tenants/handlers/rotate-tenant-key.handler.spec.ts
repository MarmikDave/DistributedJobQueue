import { Test, TestingModule } from '@nestjs/testing';
import { RotateTenantKeyCommandHandler } from './rotate-tenant-key.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Tenant } from '../../../infrastructure/database/entities/tenant.entity';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { DeadLetterJob } from '../../../infrastructure/database/entities/dead-letter-job.entity';
import { EncryptionService } from '../../../infrastructure/auth/encryption.service';
import { DataSource } from 'typeorm';
import { RotateTenantKeyCommand } from '../commands/rotate-tenant-key.command';
import { NotFoundException } from '@nestjs/common';

describe('RotateTenantKeyCommandHandler', () => {
  let handler: RotateTenantKeyCommandHandler;
  let tenantRepo: any;
  let jobRepo: any;
  let dlqRepo: any;
  let encryptionService: any;
  let dataSource: any;
  let mockManager: any;

  beforeEach(async () => {
    tenantRepo = {
      findOne: jest.fn(),
    };
    jobRepo = {
      find: jest.fn(),
    };
    dlqRepo = {
      find: jest.fn(),
    };
    encryptionService = {
      encrypt: jest.fn().mockReturnValue({
        _isEncrypted: true,
        data: 'new-encrypted-data',
        iv: 'iv',
        authTag: 'tag',
      }),
      decrypt: jest.fn().mockReturnValue({ original: 'payload' }),
    };
    mockManager = {
      save: jest.fn().mockResolvedValue({}),
    };
    dataSource = {
      transaction: jest.fn().mockImplementation((cb) => cb(mockManager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RotateTenantKeyCommandHandler,
        {
          provide: getRepositoryToken(Tenant),
          useValue: tenantRepo,
        },
        {
          provide: getRepositoryToken(Job),
          useValue: jobRepo,
        },
        {
          provide: getRepositoryToken(DeadLetterJob),
          useValue: dlqRepo,
        },
        {
          provide: EncryptionService,
          useValue: encryptionService,
        },
        {
          provide: DataSource,
          useValue: dataSource,
        },
      ],
    }).compile();

    handler = module.get<RotateTenantKeyCommandHandler>(
      RotateTenantKeyCommandHandler,
    );
  });

  it('should successfully rotate key and re-encrypt jobs', async () => {
    const tenant = {
      id: 'tenant-1',
      encryptionKey:
        '7c8651ccaa2b2feabac34f9a0d8ec8891cf277ee359e9bf9d29efd60ee4ea819',
    };
    tenantRepo.findOne.mockResolvedValue(tenant);

    const mockJob = {
      id: 'job-1',
      payload: {
        _isEncrypted: true,
        data: 'old-encrypted-data',
        iv: 'iv',
        authTag: 'tag',
      },
      status: JobStatus.QUEUED,
    };
    jobRepo.find.mockResolvedValue([mockJob]);

    const mockDlq = {
      id: 'dlq-1',
      payload: {
        _isEncrypted: true,
        data: 'old-encrypted-data',
        iv: 'iv',
        authTag: 'tag',
      },
    };
    dlqRepo.find.mockResolvedValue([mockDlq]);

    const result = await handler.execute(
      new RotateTenantKeyCommand('tenant-1', 'actor-1'),
    );

    expect(result.success).toBe(true);
    expect(tenantRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'tenant-1' },
    });
    expect(encryptionService.decrypt).toHaveBeenCalledTimes(2);
    expect(encryptionService.encrypt).toHaveBeenCalledTimes(2);
    expect(dataSource.transaction).toHaveBeenCalled();
    expect(mockManager.save).toHaveBeenCalledTimes(3); // Job, DLQ, Tenant
    expect(tenant.encryptionKey).not.toBe(
      '7c8651ccaa2b2feabac34f9a0d8ec8891cf277ee359e9bf9d29efd60ee4ea819',
    );
  });

  it('should throw NotFoundException if tenant not found', async () => {
    tenantRepo.findOne.mockResolvedValue(null);

    await expect(
      handler.execute(new RotateTenantKeyCommand('tenant-1', 'actor-1')),
    ).rejects.toThrow(NotFoundException);
  });
});
