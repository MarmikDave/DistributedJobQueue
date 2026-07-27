import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FailJobCommand } from '../commands/fail-job.command';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import {
  JobAttempt,
  AttemptStatus,
} from '../../../infrastructure/database/entities/job-attempt.entity';
import { DeadLetterJob } from '../../../infrastructure/database/entities/dead-letter-job.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { calculateBackoff } from '../utils/backoff.util';
import { JobFailedEvent, JobMovedToDLQEvent } from '../events/job-events';

@CommandHandler(FailJobCommand)
export class FailJobCommandHandler implements ICommandHandler<FailJobCommand> {
  constructor(
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    private readonly redisService: RedisService,
    private readonly eventBus: EventBus,
  ) {}

  async execute(command: FailJobCommand): Promise<void> {
    const {
      tenantId,
      jobId,
      workerId,
      streamMessageId,
      streamTier,
      queueName,
      error,
      durationMs,
    } = command;

    const now = Date.now();

    const job = await this.jobRepo.findOne({
      where: { id: jobId, tenantId },
      relations: { queue: true },
    });

    if (!job) {
      throw new NotFoundException(`Job with ID ${jobId} not found`);
    }

    const queue = job.queue;
    const newAttemptCount = job.attemptCount;
    const maxAttempts = job.maxAttempts;

    const isDlq = newAttemptCount >= maxAttempts;

    if (isDlq) {
      // ─── Dead-Letter Queue (DLQ) Path ───
      await this.jobRepo.manager.transaction(async (manager) => {
        // Update Job Status to DEAD_LETTER
        job.status = JobStatus.DEAD_LETTER;
        job.attemptCount = newAttemptCount;
        job.completedAt = new Date();
        await manager.save(job);

        // Create DLQ Job entry
        const dlqJob = new DeadLetterJob();
        dlqJob.id = uuidv4();
        dlqJob.jobId = jobId;
        dlqJob.tenantId = tenantId;
        dlqJob.queueId = queue.id;
        dlqJob.payload = job.payload;
        dlqJob.lastError = error.message;
        dlqJob.totalAttempts = newAttemptCount;
        await manager.save(dlqJob);

        // Create Job Attempt record (immutable, append-only history)
        const attempt = new JobAttempt();
        attempt.id = uuidv4();
        attempt.jobId = jobId;
        attempt.tenantId = tenantId;
        attempt.attemptNum = newAttemptCount;
        attempt.workerId = workerId;
        attempt.startedAt = job.startedAt;
        attempt.completedAt = new Date();
        attempt.status = AttemptStatus.FAILED;
        attempt.errorMessage = error.message;
        attempt.errorStack = error.stack ?? null;
        attempt.durationMs = durationMs;
        await manager.save(attempt);
      });

      // Write to DLQ stream key in Redis
      const redis = this.redisService.getClient();
      const dlqStreamKey = `dlq:{${tenantId}:${queue.name}}`;
      await redis.xadd(
        dlqStreamKey,
        '*',
        'job_id',
        jobId,
        'queue_id',
        queue.id,
        'error',
        error.message,
        'total_attempts',
        newAttemptCount.toString(),
        'moved_at',
        now.toString(),
      );

      // Publish DLQ domain event
      this.eventBus.publish(
        new JobMovedToDLQEvent(tenantId, jobId, queue.name),
      );
    } else {
      // ─── Attempt Failure & Retry Path ───
      const backoffMs = calculateBackoff(
        newAttemptCount,
        queue.backoffBaseMs,
        queue.backoffMaxMs,
        queue.backoffType,
        true, // Enable Jitter to mitigate thundering herd
      );
      const executeAtTime = now + backoffMs;
      const executeAtDate = new Date(executeAtTime);

      await this.jobRepo.manager.transaction(async (manager) => {
        // Update Job Status to RETRY_SCHEDULED and record execute_at
        job.status = JobStatus.RETRY_SCHEDULED;
        job.attemptCount = newAttemptCount;
        job.executeAt = executeAtDate;
        await manager.save(job);

        // Create Job Attempt record (immutable, append-only history)
        const attempt = new JobAttempt();
        attempt.id = uuidv4();
        attempt.jobId = jobId;
        attempt.tenantId = tenantId;
        attempt.attemptNum = newAttemptCount;
        attempt.workerId = workerId;
        attempt.startedAt = job.startedAt;
        attempt.completedAt = new Date();
        attempt.status = AttemptStatus.FAILED;
        attempt.errorMessage = error.message;
        attempt.errorStack = error.stack ?? null;
        attempt.durationMs = durationMs;
        await manager.save(attempt);
      });

      // Add to Redis delayed set
      const redis = this.redisService.getClient();
      const delayedKey = `delayed:{${tenantId}:${queue.name}}`;
      const member = `${jobId}:${job.queueId}:${job.priority}:${newAttemptCount}:${job.maxAttempts}`;
      await redis.zadd(delayedKey, executeAtTime.toString(), member);

      // Publish failure domain event
      this.eventBus.publish(
        new JobFailedEvent(
          tenantId,
          jobId,
          queue.name,
          workerId,
          0,
          error.message,
        ),
      );
    }

    // Acknowledge the original Redis Stream message in both paths
    const redis = this.redisService.getClient();
    const streamKey = `queue:{${tenantId}:${queueName}}:${streamTier}`;
    await redis.xack(streamKey, 'workers', streamMessageId);
  }
}
