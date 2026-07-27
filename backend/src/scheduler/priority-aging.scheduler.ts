import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThanOrEqual, LessThan } from 'typeorm';
import { Job, JobStatus } from '../infrastructure/database/entities/job.entity';
import { Queue } from '../infrastructure/database/entities/queue.entity';
import { RedisService } from '../infrastructure/redis/redis.service';
import { LeaderElectionService } from './leader-election.service';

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
export class PriorityAgingScheduler {
  private readonly logger = new Logger(PriorityAgingScheduler.name);
  private readonly AGING_THRESHOLD_MS = 60000; // 60 seconds

  constructor(
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    private readonly redisService: RedisService,
    private readonly leaderElection: LeaderElectionService,
  ) {}

  private getPriorityTier(priority: number): 'high' | 'normal' | 'low' {
    if (priority <= 3) return 'high';
    if (priority <= 7) return 'normal';
    return 'low';
  }

  @Interval(30000) // Every 30 seconds
  async promoteAgingJobs(): Promise<void> {
    if (!this.leaderElection.amLeader) {
      return;
    }

    try {
      const now = Date.now();
      const threshold = new Date(now - this.AGING_THRESHOLD_MS);

      // Find QUEUED jobs with LOW priority (8-10) waiting longer than threshold
      const agingJobs = await this.jobRepo.find({
        where: {
          status: JobStatus.QUEUED,
          priority: MoreThanOrEqual(8),
          createdAt: LessThan(threshold),
        },
        take: 100,
      });

      for (const job of agingJobs) {
        const queue = await this.queueRepo.findOne({
          where: { id: job.queueId },
        });
        if (!queue) continue;

        // Promote priority (lower value is higher priority: Math.max(1, current - 3))
        const newPriority = Math.max(1, job.priority - 3);
        const oldTier = 'low'; // Since job.priority >= 8
        const newTier = this.getPriorityTier(newPriority);

        if (oldTier !== newTier) {
          const redis = this.redisService.getClient();
          const oldStreamKey = `queue:{${job.tenantId}:${queue.name}}:${oldTier}`;
          const newStreamKey = `queue:{${job.tenantId}:${queue.name}}:${newTier}`;

          // Find the message in the old stream using XRANGE
          let messageId: string | null = null;
          let fields: string[] = [];

          try {
            const messages = await redis.xrange(oldStreamKey, '-', '+');
            for (const msg of messages) {
              const msgId = msg[0];
              const msgFields = msg[1];
              let msgJobId = '';
              for (let i = 0; i < msgFields.length; i += 2) {
                if (msgFields[i] === 'job_id') {
                  msgJobId = msgFields[i + 1];
                  break;
                }
              }
              if (msgJobId === job.id) {
                messageId = msgId;
                fields = msgFields;
                break;
              }
            }

            if (messageId) {
              // Delete from old stream
              await redis.xdel(oldStreamKey, messageId);

              // Update the priority in message fields list
              for (let i = 0; i < fields.length; i += 2) {
                if (fields[i] === 'priority') {
                  fields[i + 1] = newPriority.toString();
                } else if (fields[i] === 'promoted_at') {
                  fields[i + 1] = now.toString();
                }
              }

              // Add to new stream tier
              await redis.xadd(newStreamKey, '*', ...fields);
              this.logger.log(
                `Moved job ${job.id} in Redis from low to ${newTier} stream tier`,
              );
            }
          } catch (redisErr: any) {
            this.logger.error(
              `Failed to move job ${job.id} in Redis streams: ${redisErr.message}`,
            );
          }
        }

        // Update database
        await this.jobRepo.update(job.id, { priority: newPriority });
        this.logger.log(
          `Aged job ${job.id} database priority from ${job.priority} to ${newPriority}`,
        );
      }
    } catch (err: any) {
      if (isConnectionClosingError(err)) {
        this.logger.warn('Priority aging scheduler skipped tick: DB/Redis connection is closed/closing.');
      } else {
        this.logger.error(
          `Error promoting aging jobs: ${err.message}`,
          err.stack,
        );
      }
    }
  }
}
