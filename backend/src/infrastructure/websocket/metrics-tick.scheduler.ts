import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, DataSource } from 'typeorm';
import { Tenant } from '../database/entities/tenant.entity';
import { Queue } from '../database/entities/queue.entity';
import { RedisService } from '../redis/redis.service';
import { WsEventPublisher } from './ws-event-publisher';

@Injectable()
export class MetricsTickScheduler {
  private readonly logger = new Logger(MetricsTickScheduler.name);
  private readonly lastCounts = new Map<
    string,
    { completed: number; failed: number }
  >();

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    private readonly redisService: RedisService,
    private readonly wsPublisher: WsEventPublisher,
    private readonly dataSource: DataSource,
  ) {}

  @Interval(5000) // Every 5 seconds
  async emitMetricsTick(): Promise<void> {
    if (!this.dataSource.isInitialized) {
      return;
    }

    const redis = this.redisService.getClient();
    if (redis.status !== 'ready') {
      return;
    }

    try {
      const tenants = await this.tenantRepo.find({ where: { isActive: true } });

      for (const tenant of tenants) {
        const queueDepths = await this.collectQueueDepths(tenant.id);

        // Get throughput rates from Redis counters
        const [completedStr, failedStr] = await Promise.all([
          redis.get(`metrics:${tenant.id}:completed`),
          redis.get(`metrics:${tenant.id}:failed`),
        ]);

        const currentCompleted = parseInt(completedStr || '0', 10);
        const currentFailed = parseInt(failedStr || '0', 10);

        const last = this.lastCounts.get(tenant.id) || {
          completed: 0,
          failed: 0,
        };
        const completedPerSec = Math.max(
          0,
          (currentCompleted - last.completed) / 5,
        );
        const failedPerSec = Math.max(0, (currentFailed - last.failed) / 5);

        this.lastCounts.set(tenant.id, {
          completed: currentCompleted,
          failed: currentFailed,
        });

        const throughput = { completedPerSec, failedPerSec };
        const errorRate =
          throughput.failedPerSec / (throughput.completedPerSec || 1);

        await this.wsPublisher.emit(tenant.id, 'metrics.tick', {
          throughput,
          errorRate,
          queueDepths,
          timestamp: Date.now(),
        });
      }
    } catch (err: any) {
      if (
        err.message?.includes('Connection is not established') ||
        err.message?.includes('has been closed') ||
        err.message?.includes('PromisePoolConnection') ||
        err.message?.includes('Connection is closed') ||
        err.message?.includes('Pool is closed') ||
        err.message?.includes("Can't add new command when connection is in closed state")
      ) {
        this.logger.warn(
          `Metrics tick scheduler skipped tick: DB/Redis connection is closed/closing.`,
        );
      } else {
        this.logger.error(
          `Error in metrics tick scheduler: ${err.message}`,
          err.stack,
        );
      }
    }
  }

  private async collectQueueDepths(
    tenantId: string,
  ): Promise<Record<string, any>> {
    const queues = await this.queueRepo.find({
      where: { tenantId, deletedAt: IsNull() },
    });

    const depths: Record<string, any> = {};
    const redis = this.redisService.getClient();

    for (const queue of queues) {
      const [h, n, l] = await Promise.all([
        redis.xlen(`queue:{${tenantId}:${queue.name}}:high`),
        redis.xlen(`queue:{${tenantId}:${queue.name}}:normal`),
        redis.xlen(`queue:{${tenantId}:${queue.name}}:low`),
      ]);
      depths[queue.id] = { high: h, normal: n, low: l, total: h + n + l };
    }
    return depths;
  }
}
