import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull } from 'typeorm';
import { ResumeQueueCommand } from '../commands/resume-queue.command';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { QueueResumedEvent } from '../events/queue-events';
import { NotFoundException } from '@nestjs/common';

@CommandHandler(ResumeQueueCommand)
export class ResumeQueueHandler implements ICommandHandler<ResumeQueueCommand> {
  constructor(
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    private readonly redisService: RedisService,
    private readonly eventBus: EventBus,
  ) {}

  async execute(command: ResumeQueueCommand): Promise<void> {
    const { tenantId, queueId } = command;

    // 1. Load queue with tenant and soft-delete filters
    const queue = await this.queueRepo.findOne({
      where: { id: queueId, tenantId, deletedAt: IsNull() },
    });

    if (!queue) {
      throw new NotFoundException(`Queue with ID ${queueId} not found`);
    }

    // 2. Update MySQL
    await this.queueRepo.update(queueId, { paused: false });

    // 3. Clear Redis pause flag
    const redis = this.redisService.getClient();
    await redis.del(`queue-paused:{${tenantId}:${queue.name}}`);

    // 4. Publish Event
    this.eventBus.publish(new QueueResumedEvent(tenantId, queueId, queue.name));
  }
}
