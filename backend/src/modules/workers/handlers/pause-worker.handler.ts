import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PauseWorkerCommand } from '../commands/pause-worker.command';
import {
  Worker,
  WorkerStatus,
} from '../../../infrastructure/database/entities/worker.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException } from '@nestjs/common';

@CommandHandler(PauseWorkerCommand)
export class PauseWorkerHandler implements ICommandHandler<PauseWorkerCommand> {
  constructor(
    @InjectRepository(Worker)
    private readonly workerRepo: Repository<Worker>,
    private readonly redisService: RedisService,
  ) {}

  async execute(command: PauseWorkerCommand): Promise<void> {
    const { tenantId, workerId } = command;

    // 1. Find worker in MySQL
    const worker = await this.workerRepo.findOne({
      where: { id: workerId, tenantId },
    });

    if (!worker) {
      throw new NotFoundException(`Worker with ID ${workerId} not found`);
    }

    // 2. Update status in MySQL
    await this.workerRepo.update(
      { id: workerId, tenantId },
      { status: WorkerStatus.PAUSED },
    );

    // 3. Update status in Redis
    const redis = this.redisService.getClient();
    const redisKey = `worker:{${tenantId}}:${workerId}`;
    const exists = await redis.exists(redisKey);
    if (exists) {
      await redis.hset(redisKey, { status: WorkerStatus.PAUSED });
    }
  }
}
