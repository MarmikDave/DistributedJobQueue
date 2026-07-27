import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { RetryDLQJobCommand } from '../commands/retry-dlq-job.command';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { DeadLetterJob } from '../../../infrastructure/database/entities/dead-letter-job.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException } from '@nestjs/common';
import { JobRequeuedFromDLQEvent } from '../events/job-events';

@CommandHandler(RetryDLQJobCommand)
export class RetryDLQJobCommandHandler implements ICommandHandler<RetryDLQJobCommand> {
  constructor(
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    @InjectRepository(DeadLetterJob)
    private readonly dlqRepo: Repository<DeadLetterJob>,
    private readonly redisService: RedisService,
    private readonly eventBus: EventBus,
    private readonly dataSource: DataSource,
  ) {}

  async execute(command: RetryDLQJobCommand): Promise<{ jobId: string }> {
    const {
      tenantId,
      jobId,
      modifiedPayload,
      retriedBy = 'operator',
    } = command;

    // 1. Load DLQ entry and parent job
    const dlqEntry = await this.dlqRepo.findOne({
      where: { jobId, tenantId },
    });
    if (!dlqEntry) {
      throw new NotFoundException('Job not found in dead-letter queue');
    }

    const job = await this.jobRepo.findOne({
      where: { id: jobId, tenantId, status: JobStatus.DEAD_LETTER },
      relations: { queue: true },
    });
    if (!job) {
      throw new NotFoundException(
        'Parent job not found or not in DEAD_LETTER state',
      );
    }

    const payload = modifiedPayload ?? job.payload;

    // 2. Perform transaction to reset job and mark requeue metadata
    await this.dataSource.transaction(async (manager) => {
      job.status = JobStatus.QUEUED;
      job.payload = payload;
      job.attemptCount = 0; // Reset attempt count for a fresh start
      job.workerId = null;
      job.startedAt = null;
      job.completedAt = null;
      job.result = null;
      await manager.save(job);

      dlqEntry.requeuedAt = new Date();
      dlqEntry.requeuedBy = retriedBy;
      await manager.save(dlqEntry);
    });

    // 3. Re-add to Redis Stream
    const redis = this.redisService.getClient();
    const tier = this.getPriorityTier(job.priority);
    const streamKey = `queue:{${tenantId}:${job.queue.name}}:${tier}`;

    await redis.xadd(
      streamKey,
      '*',
      'job_id',
      jobId,
      'queue_id',
      job.queueId,
      'priority',
      job.priority.toString(),
      'attempt',
      '0',
      'max_attempts',
      job.maxAttempts.toString(),
      'requeued_from_dlq',
      '1',
      'enqueued_at',
      Date.now().toString(),
    );

    // 4. Publish Event
    this.eventBus.publish(
      new JobRequeuedFromDLQEvent(tenantId, jobId, job.queue.name, retriedBy),
    );

    return { jobId };
  }

  private getPriorityTier(priority: number): 'high' | 'normal' | 'low' {
    if (priority <= 3) return 'high';
    if (priority <= 7) return 'normal';
    return 'low';
  }
}
