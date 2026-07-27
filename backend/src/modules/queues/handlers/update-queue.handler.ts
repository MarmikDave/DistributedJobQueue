import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull } from 'typeorm';
import { UpdateQueueCommand } from '../commands/update-queue.command';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import { RateLimitRule } from '../../../infrastructure/database/entities/rate-limit-rule.entity';
import { NotFoundException } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';

@CommandHandler(UpdateQueueCommand)
export class UpdateQueueHandler implements ICommandHandler<UpdateQueueCommand> {
  constructor(
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
    @InjectRepository(RateLimitRule)
    private readonly rateLimitRuleRepo: Repository<RateLimitRule>,
  ) {}

  async execute(command: UpdateQueueCommand): Promise<Queue> {
    const { tenantId, queueId, dto } = command;

    // 1. Load queue
    const queue = await this.queueRepo.findOne({
      where: { id: queueId, tenantId, deletedAt: IsNull() },
    });

    if (!queue) {
      throw new NotFoundException(`Queue with ID ${queueId} not found`);
    }

    // 2. Map updates
    const updates: Partial<Queue> = {};
    if (dto.maxConcurrency !== undefined)
      updates.maxConcurrency = dto.maxConcurrency;
    if (dto.defaultPriority !== undefined)
      updates.defaultPriority = dto.defaultPriority;
    if (dto.maxRetries !== undefined) updates.maxRetries = dto.maxRetries;
    if (dto.backoffType !== undefined) updates.backoffType = dto.backoffType;
    if (dto.backoffBaseMs !== undefined)
      updates.backoffBaseMs = dto.backoffBaseMs;
    if (dto.backoffMaxMs !== undefined) updates.backoffMaxMs = dto.backoffMaxMs;
    if (dto.rateLimitRpm !== undefined) updates.rateLimitRpm = dto.rateLimitRpm;
    if (dto.maxDepth !== undefined) updates.maxDepth = dto.maxDepth;

    await this.queueRepo.update(queueId, updates);

    // 3. Handle rate limit rule sync
    if (dto.rateLimitRpm !== undefined) {
      const existingRule = await this.rateLimitRuleRepo.findOne({
        where: { tenantId, queueId },
      });

      if (existingRule) {
        existingRule.limitCount = dto.rateLimitRpm;
        await this.rateLimitRuleRepo.save(existingRule);
      } else {
        const newRule = new RateLimitRule();
        newRule.id = uuidv4();
        newRule.tenantId = tenantId;
        newRule.queueId = queueId;
        newRule.limitCount = dto.rateLimitRpm;
        newRule.windowMs = 60000; // 1 minute window
        await this.rateLimitRuleRepo.save(newRule);
      }
    }

    // Return the updated entity
    const updatedQueue = await this.queueRepo.findOneOrFail({
      where: { id: queueId, tenantId },
    });
    return updatedQueue;
  }
}
