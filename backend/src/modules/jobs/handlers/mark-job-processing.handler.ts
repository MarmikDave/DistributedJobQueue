import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MarkJobProcessingCommand } from '../commands/mark-job-processing.command';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { JobStartedEvent } from '../events/job-events';

@CommandHandler(MarkJobProcessingCommand)
export class MarkJobProcessingCommandHandler implements ICommandHandler<MarkJobProcessingCommand> {
  constructor(
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    private readonly eventBus: EventBus,
  ) {}

  async execute(command: MarkJobProcessingCommand): Promise<void> {
    const { tenantId, jobId, workerId, attemptNum } = command;

    // 1. Fetch Job
    const job = await this.jobRepo.findOne({
      where: { id: jobId, tenantId },
      relations: { queue: true },
    });

    if (!job) {
      throw new NotFoundException(`Job with ID ${jobId} not found`);
    }

    // 2. Perform optimistic lock UPDATE on job status
    const updateResult = await this.jobRepo
      .createQueryBuilder()
      .update(Job)
      .set({
        status: JobStatus.PROCESSING,
        workerId: workerId,
        startedAt: new Date(),
        attemptCount: attemptNum,
        version: () => 'version + 1',
      })
      .where('id = :jobId', { jobId })
      .andWhere('tenant_id = :tenantId', { tenantId })
      .andWhere('status IN (:...statuses)', {
        statuses: [
          JobStatus.QUEUED,
          JobStatus.RESERVED,
          JobStatus.RETRY_SCHEDULED,
        ],
      })
      .execute();

    if (updateResult.affected === 0) {
      throw new ConflictException(
        `Job ${jobId} was already claimed or is not in QUEUED/RESERVED state.`,
      );
    }

    // 3. Emit Domain Event
    const priority = job.priority;
    const tier = this.getPriorityTier(priority);
    // Note: Active jobs count will be updated on the heartbeat of the worker
    this.eventBus.publish(
      new JobStartedEvent(tenantId, jobId, job.queue.name, tier, workerId, 1),
    );
  }

  private getPriorityTier(priority: number): 'high' | 'normal' | 'low' {
    if (priority <= 3) return 'high';
    if (priority <= 7) return 'normal';
    return 'low';
  }
}
