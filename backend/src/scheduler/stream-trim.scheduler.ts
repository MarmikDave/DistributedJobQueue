import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, DataSource } from 'typeorm';
import { Tenant } from '../infrastructure/database/entities/tenant.entity';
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
export class StreamTrimScheduler {
  private readonly logger = new Logger(StreamTrimScheduler.name);
  private readonly MAX_STREAM_LEN = 10000;

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    private readonly redisService: RedisService,
    private readonly leaderElection: LeaderElectionService,
    private readonly dataSource: DataSource,
  ) {}

  @Interval(300000) // Every 5 minutes
  async trimStreams(): Promise<void> {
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
      const redis = this.redisService.getClient();

      let trimmedCount = 0;
      for (const tenant of tenants) {
        const queues = await this.queueRepo.find({
          where: { tenantId: tenant.id, deletedAt: IsNull() },
        });

        for (const queue of queues) {
          for (const tier of ['high', 'normal', 'low']) {
            const streamKey = `queue:{${tenant.id}:${queue.name}}:${tier}`;
            await redis.xtrim(streamKey, 'MAXLEN', '~', this.MAX_STREAM_LEN);
            trimmedCount++;
          }
          const dlqKey = `dlq:{${tenant.id}:${queue.name}}`;
          await redis.xtrim(dlqKey, 'MAXLEN', '~', this.MAX_STREAM_LEN);
          trimmedCount++;
        }
      }

      if (trimmedCount > 0) {
        this.logger.log(`Trimmed ${trimmedCount} Redis streams / DLQs`);
      }
    } catch (err: any) {
      if (isConnectionClosingError(err)) {
        this.logger.warn('Stream trim scheduler skipped tick: DB/Redis connection is closed/closing.');
      } else {
        this.logger.error(`Error trimming streams: ${err.message}`, err.stack);
      }
    }
  }
}
