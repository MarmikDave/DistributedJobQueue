import { QueryHandler, IQueryHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ListWorkersQuery } from '../queries/list-workers.query';
import { Worker } from '../../../infrastructure/database/entities/worker.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';

@QueryHandler(ListWorkersQuery)
export class ListWorkersHandler implements IQueryHandler<ListWorkersQuery> {
  constructor(
    @InjectRepository(Worker)
    private readonly workerRepo: Repository<Worker>,
    private readonly redisService: RedisService,
  ) {}

  async execute(query: ListWorkersQuery): Promise<any[]> {
    const { tenantId } = query;

    // 1. Fetch workers from DB
    const workers = await this.workerRepo.find({
      where: { tenantId },
      order: { hostname: 'ASC' },
    });

    const redis = this.redisService.getClient();

    // 2. Fetch live Redis metrics for each worker
    const results = await Promise.all(
      workers.map(async (w) => {
        const redisKey = `worker:{${tenantId}}:${w.id}`;
        const redisData = await redis.hgetall(redisKey);

        if (redisData && Object.keys(redisData).length > 0) {
          const activeJobs = parseInt(redisData.active_jobs || '0', 10);
          const lastHeartbeatMs = parseInt(redisData.last_heartbeat || '0', 10);
          const liveStatus = redisData.status || w.status;

          return {
            id: w.id,
            hostname: w.hostname,
            queueNames: w.queueNames,
            maxConcurrency: w.maxConcurrency,
            version: w.version,
            status: liveStatus,
            registeredAt: w.registeredAt,
            lastHeartbeat: lastHeartbeatMs
              ? new Date(lastHeartbeatMs)
              : w.lastHeartbeat,
            activeJobs,
          };
        }

        return {
          id: w.id,
          hostname: w.hostname,
          queueNames: w.queueNames,
          maxConcurrency: w.maxConcurrency,
          version: w.version,
          status: w.status,
          registeredAt: w.registeredAt,
          lastHeartbeat: w.lastHeartbeat,
          activeJobs: 0,
        };
      }),
    );

    return results;
  }
}
