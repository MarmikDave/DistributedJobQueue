import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DeregisterWorkerCommand } from '../commands/deregister-worker.command';
import {
  Worker,
  WorkerStatus,
} from '../../../infrastructure/database/entities/worker.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException } from '@nestjs/common';

@CommandHandler(DeregisterWorkerCommand)
export class DeregisterWorkerCommandHandler implements ICommandHandler<DeregisterWorkerCommand> {
  constructor(
    @InjectRepository(Worker)
    private readonly workerRepo: Repository<Worker>,
    private readonly redisService: RedisService,
  ) {}

  async execute(command: DeregisterWorkerCommand): Promise<void> {
    const { tenantId, workerId } = command;

    // 1. MySQL: Update status to OFFLINE
    const dbWorker = await this.workerRepo.findOne({
      where: { id: workerId, tenantId },
    });
    if (!dbWorker) {
      throw new NotFoundException(`Worker with ID ${workerId} not found`);
    }

    dbWorker.status = WorkerStatus.OFFLINE;
    dbWorker.lastHeartbeat = new Date();
    await this.workerRepo.save(dbWorker);

    // 2. Redis: Delete the worker hash
    const redis = this.redisService.getClient();
    const redisKey = `worker:{${tenantId}}:${workerId}`;
    await redis.del(redisKey);
  }
}
