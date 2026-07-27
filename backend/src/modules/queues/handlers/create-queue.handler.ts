import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateQueueCommand } from '../commands/create-queue.command';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import { Tenant } from '../../../infrastructure/database/entities/tenant.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { QueueCreatedEvent } from '../events/queue-created.event';

@CommandHandler(CreateQueueCommand)
export class CreateQueueCommandHandler implements ICommandHandler<CreateQueueCommand> {
  constructor(
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    private readonly redisService: RedisService,
    private readonly eventBus: EventBus,
  ) {}

  async execute(command: CreateQueueCommand): Promise<{ queueId: string }> {
    const {
      tenantId,
      name,
      maxConcurrency,
      defaultPriority,
      maxRetries,
      backoffType,
      backoffBaseMs,
      backoffMaxMs,
      rateLimitRpm,
      maxDepth,
    } = command;

    // 1. Fetch Tenant and check active state & quotas
    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException(`Tenant with ID ${tenantId} not found`);
    }
    if (!tenant.isActive) {
      throw new ForbiddenException(`Tenant is inactive`);
    }

    const currentQueuesCount = await this.queueRepo.count({
      where: { tenantId },
    });
    if (currentQueuesCount >= tenant.maxQueues) {
      throw new ForbiddenException(
        `Queue quota exceeded (${currentQueuesCount}/${tenant.maxQueues} allowed)`,
      );
    }

    // Check if queue name is unique per tenant
    const existingQueue = await this.queueRepo.findOne({
      where: { tenantId, name },
    });
    if (existingQueue) {
      throw new ConflictException(
        `Queue with name "${name}" already exists for this tenant`,
      );
    }

    // 2. Save new queue in MySQL
    const queue = new Queue();
    queue.id = uuidv4();
    queue.tenantId = tenantId;
    queue.name = name;
    queue.maxConcurrency = maxConcurrency;
    queue.defaultPriority = defaultPriority;
    queue.maxRetries = maxRetries;
    queue.backoffType = backoffType;
    queue.backoffBaseMs = backoffBaseMs;
    queue.backoffMaxMs = backoffMaxMs;
    queue.rateLimitRpm = rateLimitRpm ?? null;
    queue.maxDepth = maxDepth ?? null;

    await this.queueRepo.save(queue);

    // 3. Atomically configure Redis Streams & Consumer Groups
    const redis = this.redisService.getClient();
    const streams = [
      `queue:{${tenantId}:${name}}:high`,
      `queue:{${tenantId}:${name}}:normal`,
      `queue:{${tenantId}:${name}}:low`,
      `dlq:{${tenantId}:${name}}`,
    ];

    for (const streamKey of streams) {
      try {
        await redis.xgroup('CREATE', streamKey, 'workers', '$', 'MKSTREAM');
      } catch (err: any) {
        if (!err.message.includes('BUSYGROUP')) {
          throw err;
        }
      }
    }

    // 4. Dispatch domain event
    this.eventBus.publish(new QueueCreatedEvent(tenantId, queue.id, name));

    return { queueId: queue.id };
  }
}
