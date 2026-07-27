import { QueryHandler, IQueryHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, MoreThanOrEqual } from 'typeorm';
import { GetQueueMetricsQuery } from '../queries/get-queue-metrics.query';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import {
  JobAttempt,
  AttemptStatus,
} from '../../../infrastructure/database/entities/job-attempt.entity';
import { Worker, WorkerStatus } from '../../../infrastructure/database/entities/worker.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException } from '@nestjs/common';

@QueryHandler(GetQueueMetricsQuery)
export class GetQueueMetricsHandler implements IQueryHandler<GetQueueMetricsQuery> {
  constructor(
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    @InjectRepository(JobAttempt)
    private readonly jobAttemptRepo: Repository<JobAttempt>,
    @InjectRepository(Worker)
    private readonly workerRepo: Repository<Worker>,
    private readonly redisService: RedisService,
  ) {}

  async execute(query: GetQueueMetricsQuery) {
    const { tenantId, queueId, timeRange } = query;

    // 1. Load queue
    const queue = await this.queueRepo.findOne({
      where: { id: queueId, tenantId, deletedAt: IsNull() },
    });

    if (!queue) {
      throw new NotFoundException(`Queue with ID ${queueId} not found`);
    }

    // 2. Fetch live depths from Redis
    const redis = this.redisService.getClient();
    const [highLen, normalLen, lowLen, dlqDepth] = await Promise.all([
      redis.xlen(`queue:{${tenantId}:${queue.name}}:high`),
      redis.xlen(`queue:{${tenantId}:${queue.name}}:normal`),
      redis.xlen(`queue:{${tenantId}:${queue.name}}:low`),
      redis.xlen(`dlq:{${tenantId}:${queue.name}}`),
    ]);
    const totalDepth = highLen + normalLen + lowLen;

    // 3. Compute duration & start time based on timeRange
    let durationSeconds = 3600;
    if (timeRange === '24h') {
      durationSeconds = 86400;
    } else if (timeRange === '7d') {
      durationSeconds = 604800;
    }
    const startTime = new Date(Date.now() - durationSeconds * 1000);

    // 4. Query MySQL for throughput stats and active workers
    const [completedCount, failedCount, activeWorkers] = await Promise.all([
      this.jobAttemptRepo.count({
        where: {
          tenantId,
          status: AttemptStatus.COMPLETED,
          completedAt: MoreThanOrEqual(startTime),
          job: { queueId },
        },
        relations: { job: true },
      }),
      this.jobAttemptRepo.count({
        where: {
          tenantId,
          status: AttemptStatus.FAILED,
          completedAt: MoreThanOrEqual(startTime),
          job: { queueId },
        },
        relations: { job: true },
      }),
      this.workerRepo.find({
        where: { tenantId, status: WorkerStatus.ACTIVE },
      }),
    ]);

    const completedPerSec = completedCount / durationSeconds;
    const failedPerSec = failedCount / durationSeconds;
    const totalThroughput = completedPerSec + failedPerSec;
    const errorRate = totalThroughput > 0 ? failedPerSec / totalThroughput : 0;

    const filteredActiveWorkersCount = activeWorkers.filter((w) =>
      w.queueNames?.includes(queue.name),
    ).length;

    return {
      queueId,
      queueName: queue.name,
      depth: {
        high: highLen,
        normal: normalLen,
        low: lowLen,
        total: totalDepth,
      },
      dlqDepth,
      throughput: { completedPerSec, failedPerSec },
      throughputRate: completedPerSec,
      errorRate,
      activeWorkers: filteredActiveWorkersCount,
      processedCount: completedCount,
      failedCount: failedCount,
      paused: queue.paused,
      deletedAt: queue.deletedAt,
    };
  }
}
