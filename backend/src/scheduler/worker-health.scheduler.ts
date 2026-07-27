import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, Not, DataSource } from 'typeorm';
import { Tenant } from '../infrastructure/database/entities/tenant.entity';
import {
  Worker,
  WorkerStatus,
} from '../infrastructure/database/entities/worker.entity';
import { Job, JobStatus } from '../infrastructure/database/entities/job.entity';
import {
  JobAttempt,
  AttemptStatus,
} from '../infrastructure/database/entities/job-attempt.entity';
import { DeadLetterJob } from '../infrastructure/database/entities/dead-letter-job.entity';
import { RedisService } from '../infrastructure/redis/redis.service';
import { LeaderElectionService } from './leader-election.service';
import { EventBus } from '@nestjs/cqrs';
import { WorkerStaleEvent } from '../modules/workers/events/worker-events';
import { JobMovedToDLQEvent } from '../modules/jobs/events/job-events';
import { v4 as uuidv4 } from 'uuid';

/** Returns true for expected pool/connection errors that occur during app shutdown. */
function isConnectionClosingError(err: any): boolean {
  const msg: string = err?.message ?? '';
  return (
    msg.includes('Connection is not established') ||
    msg.includes('has been closed') ||
    msg.includes('PromisePoolConnection') ||
    msg.includes('Connection is closed') ||
    msg.includes('Pool is closed') ||
    msg.includes("Can't add new command when connection is in closed state")
  );
}

@Injectable()
export class WorkerHealthScheduler {
  private readonly logger = new Logger(WorkerHealthScheduler.name);
  private readonly STALE_THRESHOLD_MS = 15000; // 3 heartbeats * 5s = 15s

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(Worker)
    private readonly workerRepo: Repository<Worker>,
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    private readonly redisService: RedisService,
    private readonly leaderElection: LeaderElectionService,
    private readonly eventBus: EventBus,
    private readonly dataSource: DataSource,
  ) {}

  @Interval(10000) // Every 10 seconds
  async checkWorkerHealth(): Promise<void> {
    if (!this.dataSource.isInitialized) {
      return;
    }

    const redis = this.redisService.getClient();
    if (redis.status !== 'ready') {
      return;
    }

    if (!this.leaderElection.amLeader) {
      return;
    }

    try {
      const tenants = await this.tenantRepo.find({ where: { isActive: true } });

      for (const tenant of tenants) {
        await this.checkTenantWorkers(tenant.id);
      }
    } catch (err: any) {
      if (isConnectionClosingError(err)) {
        this.logger.warn('Worker health scheduler skipped tick: DB/Redis connection is closed/closing.');
      } else {
        this.logger.error(
          `Error checking worker health: ${err.message}`,
          err.stack,
        );
      }
    }
  }

  private async checkTenantWorkers(tenantId: string): Promise<void> {
    const redis = this.redisService.getClient();
    const timeRes = await redis.time();
    const now =
      Number(timeRes[0]) * 1000 + Math.floor(Number(timeRes[1]) / 1000);
    const pattern = `worker:{${tenantId}}:*`;

    let cursor = '0';
    do {
      const [nextCursor, keys] = await redis.scan(
        cursor,
        'MATCH',
        pattern,
        'COUNT',
        100,
      );
      cursor = nextCursor;

      for (const key of keys) {
        const heartbeatMs = await redis.hget(key, 'last_heartbeat');
        if (!heartbeatMs) {
          continue;
        }

        const age = now - parseInt(heartbeatMs, 10);
        if (age > this.STALE_THRESHOLD_MS) {
          const parts = key.split(':');
          const workerId = parts[2];
          await this.markWorkerStale(tenantId, workerId, key);
        }
      }
    } while (cursor !== '0');
  }

  private async markWorkerStale(
    tenantId: string,
    workerId: string,
    redisKey: string,
  ): Promise<void> {
    this.logger.warn(`Worker ${workerId} is STALE — last heartbeat > 15s ago`);

    const redis = this.redisService.getClient();

    // 1. Get queues worker was processing from Redis
    const queueNamesStr = await redis.hget(redisKey, 'queue_names');
    let queueNames: string[] = [];
    if (queueNamesStr) {
      try {
        queueNames = JSON.parse(queueNamesStr);
      } catch {
        queueNames = [];
      }
    }

    // Fall back to database if Redis key has partially expired or is corrupt
    if (queueNames.length === 0) {
      const dbWorker = await this.workerRepo.findOne({
        where: { id: workerId, tenantId },
      });
      if (dbWorker && dbWorker.queueNames) {
        queueNames = dbWorker.queueNames;
      }
    }

    // 2. Update MySQL status to STALE
    await this.workerRepo.update(
      { id: workerId, tenantId, status: Not(WorkerStatus.STALE) },
      { status: WorkerStatus.STALE },
    );

    // 3. XAUTOCLAIM orphaned PEL entries from each stream tier
    let totalRecovered = 0;
    for (const queueName of queueNames) {
      for (const tier of ['high', 'normal', 'low'] as const) {
        const recovered = await this.reclaimOrphanedMessages(
          tenantId,
          queueName,
          tier,
          workerId,
        );
        totalRecovered += recovered;
      }
    }

    // 4. Delete stale worker hash from Redis
    await redis.del(redisKey);

    // 5. Emit WorkerStaleEvent
    this.eventBus.publish(
      new WorkerStaleEvent(tenantId, workerId, queueNames, totalRecovered),
    );
  }

  private async reclaimOrphanedMessages(
    tenantId: string,
    queueName: string,
    tier: 'high' | 'normal' | 'low',
    staleWorkerId: string,
  ): Promise<number> {
    const redis = this.redisService.getClient();
    const streamKey = `queue:{${tenantId}:${queueName}}:${tier}`;
    const IDLE_MS = parseInt(
      process.env.WORKER_RECOVERY_IDLE_MS || '30000',
      10,
    ); // Reclaim PEL entries idle > threshold

    let cursor = '0-0';
    let recoveredCount = 0;

    do {
      try {
        const result = (await redis.xautoclaim(
          streamKey,
          'workers',
          'recovery-consumer',
          IDLE_MS,
          cursor,
          'COUNT',
          10,
        )) as any;

        cursor = result[0];
        const messages = result[1] || [];

        for (const msg of messages) {
          const messageId = msg[0];
          const fields = msg[1];

          let jobId = '';
          for (let i = 0; i < fields.length; i += 2) {
            if (fields[i] === 'job_id') {
              jobId = fields[i + 1];
              break;
            }
          }

          if (jobId) {
            try {
              await this.reQueueOrphanedJob(
                tenantId,
                queueName,
                jobId,
                tier,
                staleWorkerId,
                messageId,
                streamKey,
              );
              recoveredCount++;
            } catch (err: any) {
              this.logger.error(
                `Failed to reclaim job ${jobId}: ${err.message}`,
                err.stack,
              );
            }
          }
        }
      } catch (err: any) {
        if (
          err.message.includes('NOGROUP') ||
          err.message.includes('no such key')
        ) {
          this.logger.debug(
            `Stream or consumer group not found for ${streamKey}. Skipping reclamation.`,
          );
        } else {
          this.logger.error(
            `Error during XAUTOCLAIM on ${streamKey}: ${err.message}`,
            err.stack,
          );
        }
        break;
      }
    } while (cursor !== '0-0');

    return recoveredCount;
  }

  private async reQueueOrphanedJob(
    tenantId: string,
    queueName: string,
    jobId: string,
    tier: 'high' | 'normal' | 'low',
    staleWorkerId: string,
    messageId: string,
    streamKey: string,
  ): Promise<void> {
    const redis = this.redisService.getClient();

    // Fetch the job from MySQL
    const job = await this.jobRepo.findOne({ where: { id: jobId, tenantId } });
    if (
      !job ||
      job.status === JobStatus.COMPLETED ||
      job.status === JobStatus.DEAD_LETTER
    ) {
      // If job is already processed, clean up from PEL
      await redis.xack(streamKey, 'workers', messageId);
      return;
    }

    if (job.attemptCount >= job.maxAttempts) {
      // Move to Dead-Letter Queue (DLQ) path
      await this.jobRepo.manager.transaction(async (manager) => {
        // Update Job Status to DEAD_LETTER
        job.status = JobStatus.DEAD_LETTER;
        job.completedAt = new Date();
        job.workerId = null;
        await manager.save(job);

        // Create DLQ Job entry
        const dlqJob = new DeadLetterJob();
        dlqJob.id = uuidv4();
        dlqJob.jobId = jobId;
        dlqJob.tenantId = tenantId;
        dlqJob.queueId = job.queueId;
        dlqJob.payload = job.payload;
        dlqJob.lastError = 'Worker heartbeat timeout';
        dlqJob.totalAttempts = job.attemptCount;
        await manager.save(dlqJob);

        // Create Job Attempt record
        const attempt = new JobAttempt();
        attempt.id = uuidv4();
        attempt.jobId = jobId;
        attempt.tenantId = tenantId;
        attempt.attemptNum = job.attemptCount;
        attempt.workerId = staleWorkerId;
        attempt.startedAt = job.startedAt;
        attempt.completedAt = new Date();
        attempt.status = AttemptStatus.FAILED;
        attempt.errorMessage = 'Worker heartbeat timeout';
        attempt.durationMs =
          Date.now() - (job.startedAt ? job.startedAt.getTime() : Date.now());
        await manager.save(attempt);
      });

      // Write to DLQ stream key in Redis
      const dlqStreamKey = `dlq:{${tenantId}:${queueName}}`;
      await redis.xadd(
        dlqStreamKey,
        '*',
        'job_id',
        jobId,
        'queue_id',
        job.queueId,
        'error',
        'Worker heartbeat timeout',
        'total_attempts',
        job.attemptCount.toString(),
        'moved_at',
        Date.now().toString(),
      );

      // Acknowledge claimed message
      await redis.xack(streamKey, 'workers', messageId);

      // Publish DLQ event
      this.eventBus.publish(new JobMovedToDLQEvent(tenantId, jobId, queueName));
      this.logger.warn(
        `Job ${jobId} exceeded max attempts and was moved to DLQ`,
      );
    } else {
      // Re-queue immediately path
      await this.jobRepo.manager.transaction(async (manager) => {
        // Reset status to QUEUED
        job.status = JobStatus.QUEUED;
        job.workerId = null;
        await manager.save(job);

        // Create Job Attempt record
        const attempt = new JobAttempt();
        attempt.id = uuidv4();
        attempt.jobId = jobId;
        attempt.tenantId = tenantId;
        attempt.attemptNum = job.attemptCount;
        attempt.workerId = staleWorkerId;
        attempt.startedAt = job.startedAt;
        attempt.completedAt = new Date();
        attempt.status = AttemptStatus.FAILED;
        attempt.errorMessage = 'Worker heartbeat timeout';
        attempt.durationMs =
          Date.now() - (job.startedAt ? job.startedAt.getTime() : Date.now());
        await manager.save(attempt);
      });

      // Re-add to active stream for fresh delivery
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
        job.attemptCount.toString(),
        'max_attempts',
        job.maxAttempts.toString(),
        'recovered_at',
        Date.now().toString(),
      );

      // Acknowledge old claimed message
      await redis.xack(streamKey, 'workers', messageId);
      this.logger.log(
        `Job ${jobId} reclaimed from stale worker ${staleWorkerId} and re-queued`,
      );
    }
  }
}
