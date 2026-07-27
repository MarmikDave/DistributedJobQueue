import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { CompleteJobCommand } from '../commands/complete-job.command';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import {
  JobAttempt,
  AttemptStatus,
} from '../../../infrastructure/database/entities/job-attempt.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { JobCompletedEvent } from '../events/job-events';
import { QueueDepthUpdateEvent } from '../../queues/events/queue-events';
import { CronExpressionParser } from 'cron-parser';

@CommandHandler(CompleteJobCommand)
export class CompleteJobCommandHandler implements ICommandHandler<CompleteJobCommand> {
  constructor(
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    private readonly redisService: RedisService,
    private readonly eventBus: EventBus,
  ) {}

  async execute(command: CompleteJobCommand): Promise<void> {
    const {
      tenantId,
      jobId,
      workerId,
      streamMessageId,
      streamTier,
      queueName,
      result,
      durationMs,
    } = command;

    // 1. MySQL Transaction
    const jobCreatedAt: Date = await this.jobRepo.manager.transaction(
      async (manager) => {
        const job = await manager.findOne(Job, {
          where: { id: jobId, tenantId },
        });
        if (!job) {
          throw new NotFoundException(`Job with ID ${jobId} not found`);
        }

        // Update Job status and check cron reschedule
        if (job.cron) {
          try {
            const interval = CronExpressionParser.parse(job.cron, {
              currentDate: new Date(),
            });
            const nextRun = interval.next().toDate();
            job.status = JobStatus.DELAYED;
            job.executeAt = nextRun;
            job.attemptCount = 0; // Reset for next cron cycle
            job.result = result;
          } catch (err: any) {
            job.status = JobStatus.COMPLETED;
            job.result = {
              error: `Cron reschedule failed: ${err.message}`,
              ...result,
            };
            job.completedAt = new Date();
          }
        } else {
          job.status = JobStatus.COMPLETED;
          job.result = result;
          job.completedAt = new Date();
        }
        await manager.save(job);

        // Insert Job Attempt record (immutable, append-only history)
        const attempt = new JobAttempt();
        attempt.id = uuidv4();
        attempt.jobId = jobId;
        attempt.tenantId = tenantId;
        attempt.attemptNum = job.attemptCount || 1;
        attempt.workerId = workerId;
        attempt.startedAt = job.startedAt;
        attempt.completedAt = new Date();
        attempt.status = AttemptStatus.COMPLETED;
        attempt.durationMs = durationMs;
        await manager.save(attempt);

        return job.createdAt;
      },
    );

    // 2. Acknowledge Redis Stream message (XACK)
    const redis = this.redisService.getClient();
    const streamKey = `queue:{${tenantId}:${queueName}}:${streamTier}`;
    await redis.xack(streamKey, 'workers', streamMessageId);

    // If job was rescheduled as delayed, add it to the delayed sorted set in Redis
    const job = await this.jobRepo.findOne({ where: { id: jobId, tenantId } });
    if (job && job.status === JobStatus.DELAYED && job.executeAt) {
      const delayedKey = `delayed:{${tenantId}:${queueName}}`;
      const member = `${jobId}:${job.queueId}:${job.priority}:0:${job.maxAttempts}`;
      await redis.zadd(delayedKey, job.executeAt.getTime().toString(), member);
    }

    // 3. Dispatch Domain Events
    this.eventBus.publish(
      new JobCompletedEvent(
        tenantId,
        jobId,
        queueName,
        durationMs,
        workerId,
        0,
        jobCreatedAt.getTime(),
      ),
    );

    // 4. Emit depth update (depth went down after XACK)
    try {
      if (job) {
        const currentDepth = await this.jobRepo.count({
          where: {
            queueId: job.queueId,
            status: In([
              JobStatus.QUEUED,
              JobStatus.PROCESSING,
              JobStatus.RETRY_SCHEDULED,
              JobStatus.RESERVED,
            ]),
          },
        });
        this.eventBus.publish(
          new QueueDepthUpdateEvent(
            tenantId,
            job.queueId,
            queueName,
            currentDepth,
          ),
        );
      }
    } catch (_) {}
  }
}
