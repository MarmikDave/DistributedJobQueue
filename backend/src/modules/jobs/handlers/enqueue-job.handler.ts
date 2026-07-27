import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, In } from 'typeorm';
import { EnqueueJobCommand } from '../commands/enqueue-job.command';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import { Tenant } from '../../../infrastructure/database/entities/tenant.entity';
import { RateLimitRule } from '../../../infrastructure/database/entities/rate-limit-rule.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  HttpException,
  HttpStatus,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { JobEnqueuedEvent } from '../events/job-events';
import { QueueDepthUpdateEvent } from '../../queues/events/queue-events';
import { CronExpressionParser } from 'cron-parser';
import { EncryptionService } from '../../../infrastructure/auth/encryption.service';

@CommandHandler(EnqueueJobCommand)
export class EnqueueJobCommandHandler implements ICommandHandler<EnqueueJobCommand> {
  constructor(
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(RateLimitRule)
    private readonly rateLimitRuleRepo: Repository<RateLimitRule>,
    private readonly redisService: RedisService,
    private readonly eventBus: EventBus,
    private readonly encryptionService: EncryptionService,
  ) {}

  async execute(command: EnqueueJobCommand): Promise<{ jobId: string }> {
    const {
      tenantId,
      queueId,
      payload,
      priority,
      delayMs,
      scheduledAt,
      ttlSeconds,
      idempotencyKey,
      maxAttempts,
      cron,
      timeoutSeconds,
    } = command;

    const now = Date.now();

    // 1. Load Queue and Tenant
    const queue = await this.queueRepo.findOne({
      where: { id: queueId, tenantId },
    });
    if (!queue) {
      throw new NotFoundException(`Queue with ID ${queueId} not found`);
    }
    if (queue.deletedAt) {
      throw new ForbiddenException(`Queue is soft-deleted`);
    }

    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException(`Tenant with ID ${tenantId} not found`);
    }
    if (!tenant.isActive) {
      throw new ForbiddenException(`Tenant is inactive`);
    }

    // 2. Check Idempotency Key in Redis (Lua)
    const finalJobId = uuidv4();
    if (idempotencyKey) {
      const dedupKey = `dedup:{${tenantId}:${queue.name}}`;
      const ttlMs = 24 * 60 * 60 * 1000; // 24 Hours default
      const dedupResult = await this.redisService.runDedupCheck(
        dedupKey,
        idempotencyKey,
        now,
        ttlMs,
        finalJobId,
      );

      if (dedupResult !== 'NEW') {
        // Duplicate detected, extract original job_id (member format is "idempotencyKey:jobId")
        const parts = dedupResult.split(':');
        const originalJobId = parts[1];
        // Return original jobId cleanly (controller will handle mapping to HTTP 200)
        return { jobId: originalJobId };
      }
    }

    // 3. Rate Limiting Enforcements (Lua)
    // Check tenant global maxJobsSec rate limit (sliding window of 1s)
    if (tenant.maxJobsSec && tenant.maxJobsSec > 0) {
      const isAllowed = await this.redisService.runRateLimit(
        `ratelimit:{${tenantId}}:maxJobsSec`,
        now,
        1000,
        tenant.maxJobsSec,
      );
      if (isAllowed === 0) {
        throw new HttpException(
          'Tenant maximum enqueue rate exceeded (max_jobs_sec)',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    // Check tenant-level rate limit rules
    const tenantRule = await this.rateLimitRuleRepo.findOne({
      where: { tenantId, queueId: IsNull() },
    });
    if (tenantRule) {
      const isAllowed = await this.redisService.runRateLimit(
        `ratelimit:{${tenantId}}:global`,
        now,
        tenantRule.windowMs,
        tenantRule.limitCount,
      );
      if (isAllowed === 0) {
        throw new HttpException(
          'Tenant global rate limit exceeded',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    // Check queue-level rate limit rules
    const queueRule = await this.rateLimitRuleRepo.findOne({
      where: { tenantId, queueId },
    });
    const limitCount = queueRule ? queueRule.limitCount : queue.rateLimitRpm;
    const windowMs = queueRule ? queueRule.windowMs : 60000; // default to 1 min for RPM

    if (limitCount && limitCount > 0) {
      const isAllowed = await this.redisService.runRateLimit(
        `ratelimit:{${tenantId}:${queue.name}}`,
        now,
        windowMs,
        limitCount,
      );
      if (isAllowed === 0) {
        throw new HttpException(
          `Rate limit exceeded for queue "${queue.name}"`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    // 4. Check Queue Depth Limit
    if (queue.maxDepth && queue.maxDepth > 0) {
      const activeJobsCount = await this.jobRepo.count({
        where: { tenantId, queueId, status: JobStatus.QUEUED },
      });
      if (activeJobsCount >= queue.maxDepth) {
        throw new HttpException(
          `Queue depth limit reached (${activeJobsCount}/${queue.maxDepth})`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    // 5. Calculate execute_at and Determine Status
    let executeAt: Date | null = null;
    let status = JobStatus.QUEUED;

    if (cron) {
      try {
        const interval = CronExpressionParser.parse(cron, {
          currentDate: new Date(now),
        });
        executeAt = interval.next().toDate();
        status = JobStatus.DELAYED;
      } catch (err: any) {
        throw new HttpException(
          `Invalid cron expression: ${err.message}`,
          HttpStatus.BAD_REQUEST,
        );
      }
    } else if (delayMs && delayMs > 0) {
      executeAt = new Date(now + delayMs);
      status = JobStatus.DELAYED;
    } else if (scheduledAt) {
      executeAt = new Date(scheduledAt);
      if (executeAt.getTime() > now) {
        status = JobStatus.DELAYED;
      } else {
        executeAt = null; // Execute immediately if scheduled time is in the past
      }
    }

    // 6. Write Job to MySQL
    const job = new Job();
    job.id = finalJobId;
    job.tenantId = tenantId;
    job.queueId = queueId;
    job.status = status;
    job.priority = priority;

    if (tenant.encryptionKey) {
      job.payload = this.encryptionService.encrypt(
        payload,
        tenant.encryptionKey,
      );
    } else {
      job.payload = payload;
    }

    job.idempotencyKey = idempotencyKey ?? null;
    job.maxAttempts = maxAttempts ?? queue.maxRetries;
    job.attemptCount = 0;
    job.scheduledAt = scheduledAt ? new Date(scheduledAt) : null;
    job.executeAt = executeAt;
    job.ttlSeconds = ttlSeconds ?? null;
    job.cron = cron ?? null;
    job.timeoutSeconds = timeoutSeconds ?? 30;

    await this.jobRepo.save(job);

    // 7. Route to Redis Layer
    const tier = this.getPriorityTier(priority);
    try {
      if (status === JobStatus.DELAYED) {
        // Add to Sorted Set
        const delayedKey = `delayed:{${tenantId}:${queue.name}}`;
        const member = `${finalJobId}:${queueId}:${priority}:0:${job.maxAttempts}`;
        await this.redisService
          .getClient()
          .zadd(delayedKey, executeAt!.getTime().toString(), member);
      } else {
        // Add to Stream via XADD
        const streamKey = `queue:{${tenantId}:${queue.name}}:${tier}`;
        await this.redisService
          .getClient()
          .xadd(
            streamKey,
            '*',
            'job_id',
            finalJobId,
            'queue_id',
            queueId,
            'priority',
            priority.toString(),
            'attempt',
            '0',
            'max_attempts',
            job.maxAttempts.toString(),
            'enqueued_at',
            now.toString(),
          );
      }
    } catch (err: any) {
      throw new HttpException(
        `Redis storage unavailable, job enqueued for background recovery: ${err.message}`,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    // 8. Publish Domain Events
    this.eventBus.publish(
      new JobEnqueuedEvent(
        tenantId,
        finalJobId,
        queueId,
        queue.name,
        priority,
        status,
        tier,
      ),
    );

    // 9. Publish queue depth update event (only for immediately-queued jobs, not delayed)
    if (status === JobStatus.QUEUED) {
      try {
        const currentDepth = await this.jobRepo.count({
          where: {
            queueId,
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
            queueId,
            queue.name,
            currentDepth,
          ),
        );
      } catch (_) {}
    }

    return { jobId: finalJobId };
  }

  private getPriorityTier(priority: number): 'high' | 'normal' | 'low' {
    if (priority <= 3) return 'high';
    if (priority <= 7) return 'normal';
    return 'low';
  }
}
