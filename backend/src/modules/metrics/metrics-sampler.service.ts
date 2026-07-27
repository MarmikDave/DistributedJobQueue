import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, In } from 'typeorm';
import { InjectMetric } from '@willsoto/nestjs-prometheus';
import { Gauge } from 'prom-client';
import { DataSource } from 'typeorm';
import { Tenant } from '../../infrastructure/database/entities/tenant.entity';
import { Queue } from '../../infrastructure/database/entities/queue.entity';
import { DeadLetterJob } from '../../infrastructure/database/entities/dead-letter-job.entity';
import {
  Worker,
  WorkerStatus,
} from '../../infrastructure/database/entities/worker.entity';
import { RedisService } from '../../infrastructure/redis/redis.service';

@Injectable()
export class MetricsSamplerService implements OnApplicationBootstrap {
  private readonly logger = new Logger(MetricsSamplerService.name);

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    @InjectRepository(DeadLetterJob)
    private readonly dlqRepo: Repository<DeadLetterJob>,
    @InjectRepository(Worker)
    private readonly workerRepo: Repository<Worker>,
    private readonly redisService: RedisService,
    private readonly dataSource: DataSource,

    @InjectMetric('redis_stream_length')
    private readonly streamLength: Gauge<string>,

    @InjectMetric('redis_pel_size')
    private readonly pelSize: Gauge<string>,

    @InjectMetric('dlq_depth')
    private readonly dlqDepth: Gauge<string>,

    @InjectMetric('db_pool_active_connections')
    private readonly dbPoolActive: Gauge<string>,

    @InjectMetric('db_pool_idle_connections')
    private readonly dbPoolIdle: Gauge<string>,

    @InjectMetric('db_pool_waiting_connections')
    private readonly dbPoolWaiting: Gauge<string>,

    @InjectMetric('worker_registered_count')
    private readonly workerRegisteredCount: Gauge<string>,
  ) {}

  onApplicationBootstrap() {
    // Initial sample run on startup once DB connection is established
    this.sampleMetrics().catch((err) => {
      this.logger.error(
        `Error during initial metrics sampling: ${err.message}`,
      );
    });
  }

  @Interval(15000) // Sample metrics every 15 seconds
  async sampleMetrics(): Promise<void> {
    // Prevent queries if datasource has not finished initializing or is closed
    if (!this.dataSource.isInitialized) {
      return;
    }

    const redis = this.redisService.getClient();
    if (redis.status !== 'ready') {
      return;
    }

    try {

      // 1. Fetch active tenants
      const tenants = await this.tenantRepo.find({ where: { isActive: true } });
      const activeTenantIds = tenants.map((t) => t.id);

      if (activeTenantIds.length === 0) {
        return;
      }

      // 2. Fetch worker counts grouped by tenantId in 1 query
      const workerCounts = await this.workerRepo
        .createQueryBuilder('worker')
        .select('worker.tenantId', 'tenantId')
        .addSelect('COUNT(*)', 'count')
        .where('worker.status IN (:...statuses)', {
          statuses: [WorkerStatus.ACTIVE, WorkerStatus.PAUSED],
        })
        .andWhere('worker.tenantId IN (:...tenantIds)', {
          tenantIds: activeTenantIds,
        })
        .groupBy('worker.tenantId')
        .getRawMany();

      const workerCountMap = new Map<string, number>();
      workerCounts.forEach((row) => {
        workerCountMap.set(row.tenantId, parseInt(row.count, 10) || 0);
      });

      // Set worker_registered_count gauge for all active tenants
      for (const tenant of tenants) {
        const count = workerCountMap.get(tenant.id) ?? 0;
        this.workerRegisteredCount.set({ tenant: tenant.id }, count);
      }

      // 3. Fetch active queues across active tenants in 1 query
      const queues = await this.queueRepo
        .createQueryBuilder('queue')
        .innerJoin('queue.tenant', 'tenant')
        .where('tenant.isActive = :isActive', { isActive: true })
        .andWhere('queue.deletedAt IS NULL')
        .getMany();

      // 4. Fetch DLQ counts grouped by tenant and queue in 1 query
      const dlqCounts = await this.dlqRepo
        .createQueryBuilder('dlq')
        .select('dlq.tenantId', 'tenantId')
        .addSelect('dlq.queueId', 'queueId')
        .addSelect('COUNT(*)', 'count')
        .where('dlq.tenantId IN (:...tenantIds)', {
          tenantIds: activeTenantIds,
        })
        .groupBy('dlq.tenantId')
        .addGroupBy('dlq.queueId')
        .getRawMany();

      const dlqCountMap = new Map<string, number>();
      dlqCounts.forEach((row) => {
        dlqCountMap.set(
          `${row.tenantId}:${row.queueId}`,
          parseInt(row.count, 10) || 0,
        );
      });

      // 5. Iterate queues to query Redis stream length, PEL size, and set DLQ depth gauge
      for (const queue of queues) {
        // Set DLQ depth gauge using the batched map
        const dlqCount = dlqCountMap.get(`${queue.tenantId}:${queue.id}`) ?? 0;
        this.dlqDepth.set(
          { tenant: queue.tenantId, queue: queue.name },
          dlqCount,
        );

        // Redis stream length and PEL size for high, normal, low tiers
        const tiers: ('high' | 'normal' | 'low')[] = ['high', 'normal', 'low'];
        for (const tier of tiers) {
          const streamKey = `queue:{${queue.tenantId}:${queue.name}}:${tier}`;

          // Sample Stream Length
          try {
            const length = await redis.xlen(streamKey);
            this.streamLength.set(
              { tenant: queue.tenantId, queue_name: queue.name, tier },
              length,
            );
          } catch (err: any) {
            this.streamLength.set(
              { tenant: queue.tenantId, queue_name: queue.name, tier },
              0,
            );
          }

          // Sample PEL size
          try {
            const pendingSummary = await redis.xpending(streamKey, 'workers');
            const pendingCount = pendingSummary
              ? parseInt(pendingSummary[0] as string, 10) || 0
              : 0;
            this.pelSize.set(
              { tenant: queue.tenantId, queue_name: queue.name, tier },
              pendingCount,
            );
          } catch (err: any) {
            this.pelSize.set(
              { tenant: queue.tenantId, queue_name: queue.name, tier },
              0,
            );
          }
        }
      }

      // 6. Database pool metrics
      try {
        const pool = (this.dataSource.driver as any).pool;
        if (pool) {
          const allCount = pool._allConnections?.length ?? 0;
          const freeCount = pool._freeConnections?.length ?? 0;
          const waitingCount = pool._connectionQueue?.length ?? 0;

          this.dbPoolActive.set(allCount - freeCount);
          this.dbPoolIdle.set(freeCount);
          this.dbPoolWaiting.set(waitingCount);
        } else {
          // Try running threads queries as fallback
          const threadsConnected = await this.dataSource.query(
            "SHOW STATUS LIKE 'Threads_connected'",
          );
          const threadsRunning = await this.dataSource.query(
            "SHOW STATUS LIKE 'Threads_running'",
          );
          const connected = parseInt(threadsConnected[0]?.Value || '0', 10);
          const running = parseInt(threadsRunning[0]?.Value || '0', 10);

          this.dbPoolActive.set(running);
          this.dbPoolIdle.set(Math.max(0, connected - running));
          this.dbPoolWaiting.set(0);
        }
      } catch (poolErr: any) {
        this.logger.warn(
          `Could not read database connection pool statistics: ${poolErr.message}`,
        );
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
          `Metrics sampler skipped tick: Database or Redis connection is closed/closing.`,
        );
      } else {
        this.logger.error(
          `Error during metrics sampling tick: ${err.message}`,
          err.stack,
        );
      }
    }
  }
}
