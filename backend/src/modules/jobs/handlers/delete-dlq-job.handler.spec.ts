import { Test, TestingModule } from '@nestjs/testing';
import { DeleteDLQJobCommandHandler } from './delete-dlq-job.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DeadLetterJob } from '../../../infrastructure/database/entities/dead-letter-job.entity';
import { EventBus } from '@nestjs/cqrs';
import { NotFoundException } from '@nestjs/common';
import { DeleteDLQJobCommand } from '../commands/delete-dlq-job.command';

describe('DeleteDLQJobCommandHandler', () => {
  let handler: DeleteDLQJobCommandHandler;
  let dlqRepo: any;
  let eventBus: any;

  beforeEach(async () => {
    dlqRepo = {
      findOne: jest.fn(),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    eventBus = {
      publish: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeleteDLQJobCommandHandler,
        {
          provide: getRepositoryToken(DeadLetterJob),
          useValue: dlqRepo,
        },
        {
          provide: EventBus,
          useValue: eventBus,
        },
      ],
    }).compile();

    handler = module.get<DeleteDLQJobCommandHandler>(
      DeleteDLQJobCommandHandler,
    );
    jest.clearAllMocks();
  });

  it('should successfully delete a job from DLQ and publish event', async () => {
    const dlqEntry = {
      id: 'dlq-1',
      jobId: 'job-1',
      tenantId: 'tenant-1',
      queue: { name: 'my-queue' },
    };
    dlqRepo.findOne.mockResolvedValue(dlqEntry);

    const command = new DeleteDLQJobCommand('tenant-1', 'job-1');
    const result = await handler.execute(command);

    expect(result).toEqual({ deleted: true });
    expect(dlqRepo.findOne).toHaveBeenCalledWith({
      where: { jobId: 'job-1', tenantId: 'tenant-1' },
      relations: { queue: true },
    });
    expect(dlqRepo.delete).toHaveBeenCalledWith({
      jobId: 'job-1',
      tenantId: 'tenant-1',
    });
    expect(eventBus.publish).toHaveBeenCalled();
  });

  it('should throw NotFoundException if job is not in DLQ', async () => {
    dlqRepo.findOne.mockResolvedValue(null);

    const command = new DeleteDLQJobCommand('tenant-1', 'job-1');

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
    expect(dlqRepo.delete).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });
});
