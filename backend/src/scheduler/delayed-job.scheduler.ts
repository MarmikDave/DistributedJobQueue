import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, LessThan, DataSource } from 'typeorm';
import { Tenant } from '../infrastructure/database/entities/tenant.entity';
import { Queue } from '../infrastructure/database/entities/queue.entity';
import { Job, JobStatus } from '../infrastructure/database/entities/job.entity';
import { RedisService } from '../infrastructure/redis/redis.service';
import { LeaderElectionService } from './leader-election.service';
import { MetricsService } from './metrics.service';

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
export class DelayedJobScheduler {
  private readonly logger = new Logger(DelayedJobScheduler.name);

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    private readonly redisService: RedisService,
    private readonly leaderElection: LeaderElectionService,
    private readonly metricsService: MetricsService,
    private readonly dataSource: DataSource,
  ) {}

  @Interval(1000) // Every 1 second
  async promoteDelayedJobs(): Promise<void> {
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
      const timeRes = await redis.time();
      const now =
        Number(timeRes[0]) * 1000 + Math.floor(Number(timeRes[1]) / 1000);

      const tenants = await this.tenantRepo.find({ where: { isActive: true } });

      let totalPromoted = 0;
      for (const tenant of tenants) {
        const queues = await this.queueRepo.find({
          where: { tenantId: tenant.id, deletedAt: IsNull() },
        });

        for (const queue of queues) {
          const promoted = await this.promoteQueue(
            tenant.id,
            queue.name,
            queue,
            now,
          );
          totalPromoted += promoted;
        }
      }

      if (totalPromoted > 0) {
        this.logger.log(`Promoted ${totalPromoted} delayed jobs`);
      }

      // Record scheduler lag metrics
      await this.recordSchedulerLag(now);
    } catch (err: any) {
      if (isConnectionClosingError(err)) {
        this.logger.warn('Delayed job scheduler skipped tick: DB/Redis connection is closed/closing.');
      } else {
        this.logger.error(
          `Error promoting delayed jobs: ${err.message}`,
          err.stack,
        );
      }
    }
  }

  private async promoteQueue(
    tenantId: string,
    queueName: string,
    queue: Queue,
    now: number,
  ): Promise<number> {
    const delayedKey = `delayed:{${tenantId}:${queueName}}`;
    const streamPrefix = `queue:{${tenantId}:${queueName}}`;

    // Atomically promote delayed jobs via Lua script
    const promotedJobIds = await this.redisService.runPromoteDelayed(
      delayedKey,
      streamPrefix,
      now,
      100,
    );

    if (!promotedJobIds || promotedJobIds.length === 0) {
      return 0;
    }

    // Fetch the jobs in batch from MySQL (avoids N+1 queries)
    const jobs = await this.jobRepo
      .createQueryBuilder('job')
      .where('job.id IN (:...ids)', { ids: promotedJobIds })
      .andWhere('job.tenantId = :tenantId', { tenantId })
      .getMany();

    const jobsMap = new Map(jobs.map((j) => [j.id, j]));
    const validJobIdsToUpdate: string[] = [];

    for (const jobId of promotedJobIds) {
      const job = jobsMap.get(jobId);
      if (!job) continue;

      // TTL check - expire if elapsed (Scheduler check before dispatch)
      if (job.ttlSeconds && job.createdAt) {
        const expiresAt = job.createdAt.getTime() + job.ttlSeconds * 1000;
        if (now > expiresAt) {
          this.logger.warn(`Expiring job ${jobId} during promotion due to TTL`);
          await this.jobRepo.update(
            { id: jobId, tenantId },
            {
              status: JobStatus.EXPIRED,
              result: { error: 'TTL expired before promotion' } as any,
              completedAt: new Date(now),
            },
          );
          continue;
        }
      }

      if (
        job.status === JobStatus.DELAYED ||
        job.status === JobStatus.RETRY_SCHEDULED
      ) {
        validJobIdsToUpdate.push(jobId);
      }
    }

    if (validJobIdsToUpdate.length > 0) {
      // Batch update job status in MySQL (resolves N+1 updates)
      await this.jobRepo
        .createQueryBuilder()
        .update(Job)
        .set({
          status: JobStatus.QUEUED,
          executeAt: null,
          updatedAt: new Date(now),
        })
        .where('id IN (:...ids)', { ids: validJobIdsToUpdate })
        .andWhere('tenantId = :tenantId', { tenantId })
        .execute();
    }

    return validJobIdsToUpdate.length;
  }

  private async recordSchedulerLag(now: number): Promise<void> {
    const redis = this.redisService.getClient();
    try {
      const tenants = await this.tenantRepo.find({ where: { isActive: true } });
      let totalLag = 0;

      for (const tenant of tenants) {
        const queues = await this.queueRepo.find({
          where: { tenantId: tenant.id, deletedAt: IsNull() },
        });

        for (const queue of queues) {
          const delayedKey = `delayed:{${tenant.id}:${queue.name}}`;
          const count = await redis.zcount(delayedKey, '-inf', now);
          if (count > 0) {
            totalLag += count;
            this.metricsService.setSchedulerLag(count, tenant.id, queue.name);
          } else {
            this.metricsService.setSchedulerLag(0, tenant.id, queue.name);
          }
        }
      }

      // Also set global metric
      this.metricsService.setSchedulerLag(totalLag, 'all', 'all');
    } catch (err: any) {
      if (!isConnectionClosingError(err)) {
        this.logger.error(`Error recording scheduler lag: ${err.message}`);
      }
    }
  }

  private getPriorityTier(priority: number): 'high' | 'normal' | 'low' {
    if (priority <= 3) return 'high';
    if (priority <= 7) return 'normal';
    return 'low';
  }

  @Interval(30000) // Every 30 seconds
  async recoverOrphanedQueuedJobs(): Promise<void> {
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
      const cutoff = new Date(Date.now() - 30000); // 30 seconds ago
      const orphanedJobs = await this.jobRepo.find({
        where: {
          status: JobStatus.QUEUED,
          updatedAt: LessThan(cutoff),
        },
        relations: { queue: true },
      });

      if (orphanedJobs.length === 0) {
        return;
      }

      this.logger.log(
        `Found ${orphanedJobs.length} orphaned queued jobs in DB. Attempting to restore to Redis Streams...`,
      );

      const redis = this.redisService.getClient();

      for (const job of orphanedJobs) {
        if (!job.queue) {
          this.logger.warn(
            `Orphaned job ${job.id} has no queue relation. Skipping.`,
          );
          continue;
        }

        const tier = this.getPriorityTier(job.priority);
        const streamKey = `queue:{${job.tenantId}:${job.queue.name}}:${tier}`;

        try {
          await redis.xadd(
            streamKey,
            '*',
            'job_id',
            job.id,
            'queue_id',
            job.queueId,
            'priority',
            job.priority.toString(),
            'attempt',
            job.attemptCount.toString(),
            'max_attempts',
            job.maxAttempts.toString(),
            'enqueued_at',
            job.createdAt.getTime().toString(),
          );

          // Update updatedAt to avoid reprocessing immediately
          await this.jobRepo.update({ id: job.id }, { updatedAt: new Date() });
          this.logger.log(`Restored job ${job.id} to stream ${streamKey}`);
        } catch (err: any) {
          this.logger.error(
            `Failed to restore job ${job.id} to Redis: ${err.message}`,
          );
        }
      }
    } catch (err: any) {
      if (!isConnectionClosingError(err)) {
        this.logger.error(`Error during orphaned jobs recovery: ${err.message}`);
      }
    }
  }
}
