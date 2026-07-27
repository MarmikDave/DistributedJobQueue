import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, In, DataSource } from 'typeorm';
import { DeleteQueueCommand } from '../commands/delete-queue.command';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { QueueDeletedEvent } from '../events/queue-events';
import { NotFoundException } from '@nestjs/common';

@CommandHandler(DeleteQueueCommand)
export class DeleteQueueHandler implements ICommandHandler<DeleteQueueCommand> {
  constructor(
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    private readonly redisService: RedisService,
    private readonly eventBus: EventBus,
    private readonly dataSource: DataSource,
  ) {}

  async execute(command: DeleteQueueCommand): Promise<void> {
    const { tenantId, queueId, deletedBy } = command;

    // 1. Load queue with tenant and soft-delete filters
    const queue = await this.queueRepo.findOne({
      where: { id: queueId, tenantId, deletedAt: IsNull() },
    });

    if (!queue) {
      throw new NotFoundException(`Queue with ID ${queueId} not found`);
    }

    // 2. Perform MySQL updates within a transaction
    await this.dataSource.transaction(async (manager) => {
      // Soft-delete the queue
      await manager.update(
        Queue,
        { id: queueId, tenantId },
        {
          deletedAt: new Date(),
          paused: true,
        },
      );

      // Cancel all QUEUED, DELAYED, and RETRY_SCHEDULED jobs (cannot cancel processing/completed ones)
      await manager.update(
        Job,
        {
          queueId,
          tenantId,
          status: In([
            JobStatus.QUEUED,
            JobStatus.DELAYED,
            JobStatus.RETRY_SCHEDULED,
          ]),
        },
        { status: JobStatus.CANCELLED },
      );
    });

    // 3. Clear Redis sorted set, streams, DLQ and set pause flag in Redis
    const redis = this.redisService.getClient();
    await redis.del(`delayed:{${tenantId}:${queue.name}}`);
    await redis.del(`queue:{${tenantId}:${queue.name}}:high`);
    await redis.del(`queue:{${tenantId}:${queue.name}}:normal`);
    await redis.del(`queue:{${tenantId}:${queue.name}}:low`);
    await redis.del(`dlq:{${tenantId}:${queue.name}}`);
    await redis.set(`queue-paused:{${tenantId}:${queue.name}}`, '1');

    // 4. Publish Event
    this.eventBus.publish(new QueueDeletedEvent(tenantId, queueId, deletedBy));
  }
}
