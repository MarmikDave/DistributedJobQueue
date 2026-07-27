import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DeleteDLQJobCommand } from '../commands/delete-dlq-job.command';
import { DeadLetterJob } from '../../../infrastructure/database/entities/dead-letter-job.entity';
import { NotFoundException } from '@nestjs/common';
import { DLQJobDeletedEvent } from '../events/job-events';

@CommandHandler(DeleteDLQJobCommand)
export class DeleteDLQJobCommandHandler implements ICommandHandler<DeleteDLQJobCommand> {
  constructor(
    @InjectRepository(DeadLetterJob)
    private readonly dlqRepo: Repository<DeadLetterJob>,
    private readonly eventBus: EventBus,
  ) {}

  async execute(command: DeleteDLQJobCommand): Promise<{ deleted: boolean }> {
    const { tenantId, jobId } = command;

    const dlqEntry = await this.dlqRepo.findOne({
      where: { jobId, tenantId },
      relations: { queue: true },
    });
    if (!dlqEntry) {
      throw new NotFoundException('Job not found in dead-letter queue');
    }

    const queueName = dlqEntry.queue?.name ?? 'unknown';

    await this.dlqRepo.delete({ jobId, tenantId });

    this.eventBus.publish(new DLQJobDeletedEvent(tenantId, jobId, queueName));

    return { deleted: true };
  }
}
