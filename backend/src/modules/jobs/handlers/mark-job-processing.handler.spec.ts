import { Test, TestingModule } from '@nestjs/testing';
import { MarkJobProcessingCommandHandler } from './mark-job-processing.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import { EventBus } from '@nestjs/cqrs';
import { NotFoundException, ConflictException } from '@nestjs/common';
import { MarkJobProcessingCommand } from '../commands/mark-job-processing.command';

describe('MarkJobProcessingCommandHandler', () => {
  let handler: MarkJobProcessingCommandHandler;
  let jobRepo: any;
  let queueRepo: any;
  let eventBus: any;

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
    queueRepo = {};
    eventBus = {
      publish: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MarkJobProcessingCommandHandler,
        {
          provide: getRepositoryToken(Job),
          useValue: jobRepo,
        },
        {
          provide: getRepositoryToken(Queue),
          useValue: queueRepo,
        },
        {
          provide: EventBus,
          useValue: eventBus,
        },
      ],
    }).compile();

    handler = module.get<MarkJobProcessingCommandHandler>(
      MarkJobProcessingCommandHandler,
    );
    jest.clearAllMocks();
  });

  it('should successfully claim the job and mark it processing', async () => {
    const job = {
      id: 'job-1',
      tenantId: 'tenant-1',
      priority: 5,
      queue: { name: 'email' },
    };
    jobRepo.findOne.mockResolvedValue(job);
    updateQueryBuilder.execute.mockResolvedValue({ affected: 1 });

    const command = new MarkJobProcessingCommand(
      'tenant-1',
      'job-1',
      'worker-1',
      1,
    );

    await expect(handler.execute(command)).resolves.not.toThrow();

    expect(jobRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'job-1', tenantId: 'tenant-1' },
      relations: { queue: true },
    });
    expect(updateQueryBuilder.execute).toHaveBeenCalled();
    expect(eventBus.publish).toHaveBeenCalled();
  });

  it('should throw NotFoundException if job is not found', async () => {
    jobRepo.findOne.mockResolvedValue(null);
    const command = new MarkJobProcessingCommand(
      'tenant-1',
      'job-1',
      'worker-1',
      1,
    );

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
  });

  it('should throw ConflictException if optimistic lock fails (affected rows = 0)', async () => {
    const job = {
      id: 'job-1',
      tenantId: 'tenant-1',
      priority: 5,
      queue: { name: 'email' },
    };
    jobRepo.findOne.mockResolvedValue(job);
    updateQueryBuilder.execute.mockResolvedValue({ affected: 0 });

    const command = new MarkJobProcessingCommand(
      'tenant-1',
      'job-1',
      'worker-1',
      1,
    );

    await expect(handler.execute(command)).rejects.toThrow(ConflictException);
  });
});
