import { Test, TestingModule } from '@nestjs/testing';
import { MarkJobReservedCommandHandler } from './mark-job-reserved.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { NotFoundException, ConflictException } from '@nestjs/common';
import { MarkJobReservedCommand } from '../commands/mark-job-reserved.command';

describe('MarkJobReservedCommandHandler', () => {
  let handler: MarkJobReservedCommandHandler;
  let jobRepo: any;
  let updateQueryBuilder: any;

  beforeEach(async () => {
    updateQueryBuilder = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn(),
    };

    jobRepo = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue(updateQueryBuilder),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MarkJobReservedCommandHandler,
        {
          provide: getRepositoryToken(Job),
          useValue: jobRepo,
        },
      ],
    }).compile();

    handler = module.get<MarkJobReservedCommandHandler>(
      MarkJobReservedCommandHandler,
    );
    jest.clearAllMocks();
  });

  it('should successfully reserve the job', async () => {
    const job = { id: 'job-1', tenantId: 'tenant-1', priority: 5 };
    jobRepo.findOne.mockResolvedValue(job);
    updateQueryBuilder.execute.mockResolvedValue({ affected: 1 });

    const command = new MarkJobReservedCommand('tenant-1', 'job-1', 'worker-1');

    await expect(handler.execute(command)).resolves.not.toThrow();

    expect(jobRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'job-1', tenantId: 'tenant-1' },
    });
    expect(updateQueryBuilder.execute).toHaveBeenCalled();
  });

  it('should throw NotFoundException if job is not found', async () => {
    jobRepo.findOne.mockResolvedValue(null);
    const command = new MarkJobReservedCommand('tenant-1', 'job-1', 'worker-1');

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
  });

  it('should throw ConflictException if optimistic lock fails', async () => {
    const job = { id: 'job-1', tenantId: 'tenant-1', priority: 5 };
    jobRepo.findOne.mockResolvedValue(job);
    updateQueryBuilder.execute.mockResolvedValue({ affected: 0 });

    const command = new MarkJobReservedCommand('tenant-1', 'job-1', 'worker-1');

    await expect(handler.execute(command)).rejects.toThrow(ConflictException);
  });
});
