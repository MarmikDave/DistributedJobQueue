import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull } from 'typeorm';
import { PauseQueueCommand } from '../commands/pause-queue.command';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { QueuePausedEvent } from '../events/queue-events';
import { NotFoundException } from '@nestjs/common';

@CommandHandler(PauseQueueCommand)
export class PauseQueueHandler implements ICommandHandler<PauseQueueCommand> {
  constructor(
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    private readonly redisService: RedisService,
    private readonly eventBus: EventBus,
  ) {}

  async execute(command: PauseQueueCommand): Promise<void> {
    const { tenantId, queueId, pausedBy } = command;

    // 1. Load queue with tenant and soft-delete filters
    const queue = await this.queueRepo.findOne({
      where: { id: queueId, tenantId, deletedAt: IsNull() },
    });

    if (!queue) {
      throw new NotFoundException(`Queue with ID ${queueId} not found`);
    }

    // 2. Update MySQL
    await this.queueRepo.update(queueId, { paused: true });

    // 3. Set Redis pause flag — workers check this before each poll iteration
    const redis = this.redisService.getClient();
    await redis.set(`queue-paused:{${tenantId}:${queue.name}}`, '1');

    // 4. Publish Event
    this.eventBus.publish(
      new QueuePausedEvent(tenantId, queueId, queue.name, pausedBy),
    );
  }
}
