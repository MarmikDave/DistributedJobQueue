import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HeartbeatWorkerCommand } from '../commands/heartbeat-worker.command';
import { Worker } from '../../../infrastructure/database/entities/worker.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException } from '@nestjs/common';
import { WorkerHeartbeatEvent } from '../events/worker-events';

@CommandHandler(HeartbeatWorkerCommand)
export class HeartbeatWorkerCommandHandler implements ICommandHandler<HeartbeatWorkerCommand> {
  constructor(
    @InjectRepository(Worker)
    private readonly workerRepo: Repository<Worker>,
    private readonly redisService: RedisService,
    private readonly eventBus: EventBus,
  ) {}

  async execute(command: HeartbeatWorkerCommand): Promise<void> {
    const { tenantId, workerId, activeJobsCount } = command;

    const redis = this.redisService.getClient();
    const redisKey = `worker:{${tenantId}}:${workerId}`;
    const now = Date.now().toString();

    // 1. Check if worker exists in Redis (re-initialize if evicted)
    const exists = await redis.exists(redisKey);
    let queueNames: string[] = [];

    if (!exists) {
      const dbWorker = await this.workerRepo.findOne({
        where: { id: workerId, tenantId },
      });
      if (!dbWorker) {
        throw new NotFoundException(
          `Worker with ID ${workerId} is not registered.`,
        );
      }
      queueNames = dbWorker.queueNames;
      await redis.hset(redisKey, {
        hostname: dbWorker.hostname,
        queue_names: JSON.stringify(dbWorker.queueNames),
        status: dbWorker.status,
      });
    } else {
      const queueNamesStr = await redis.hget(redisKey, 'queue_names');
      if (queueNamesStr) {
        try {
          queueNames = JSON.parse(queueNamesStr);
        } catch {
          queueNames = [];
        }
      }
    }

    // 2. Update Redis last_heartbeat and active_jobs count
    await redis.hset(redisKey, {
      last_heartbeat: now,
      active_jobs: activeJobsCount.toString(),
    });

    // 3. Refresh Redis key expiration to 30 seconds
    await redis.expire(redisKey, 30);

    // 4. Update MySQL last_heartbeat asynchronously to avoid DB pressure
    this.workerRepo
      .update({ id: workerId, tenantId }, { lastHeartbeat: new Date() })
      .catch((err) => {
        // Swallow and log error as this is a non-blocking background write
        console.error(
          `Failed to update worker heartbeat in MySQL: ${err.message}`,
        );
      });

    // 5. Publish WorkerHeartbeatEvent
    this.eventBus.publish(
      new WorkerHeartbeatEvent(tenantId, workerId, queueNames, activeJobsCount),
    );
  }
}
