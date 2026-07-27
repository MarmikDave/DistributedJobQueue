import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RegisterWorkerCommand } from '../commands/register-worker.command';
import {
  Worker,
  WorkerStatus,
} from '../../../infrastructure/database/entities/worker.entity';
import { Tenant } from '../../../infrastructure/database/entities/tenant.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { v4 as uuidv4 } from 'uuid';

@CommandHandler(RegisterWorkerCommand)
export class RegisterWorkerCommandHandler implements ICommandHandler<RegisterWorkerCommand> {
  constructor(
    @InjectRepository(Worker)
    private readonly workerRepo: Repository<Worker>,
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    private readonly redisService: RedisService,
    private readonly jwtService: JwtService,
  ) {}

  async execute(
    command: RegisterWorkerCommand,
  ): Promise<Worker & { token: string }> {
    const {
      tenantId,
      workerId,
      hostname,
      queueNames,
      maxConcurrency,
      version,
    } = command;

    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException(`Tenant with ID ${tenantId} not found`);
    }
    if (!tenant.isActive) {
      throw new ForbiddenException(`Tenant is inactive`);
    }

    // Enforce worker quota check (FR-T3)
    const activeWorkersCount = await this.workerRepo.count({
      where: { tenantId, status: WorkerStatus.ACTIVE },
    });
    if (activeWorkersCount >= tenant.maxWorkers) {
      throw new ForbiddenException(
        `Worker registration limit reached for this tenant (${activeWorkersCount}/${tenant.maxWorkers})`,
      );
    }

    // 1. MySQL Registry Save / Upsert
    let worker = await this.workerRepo.findOne({
      where: { id: workerId, tenantId },
    });
    if (!worker) {
      worker = new Worker();
      worker.id = workerId;
      worker.tenantId = tenantId;
    }
    worker.hostname = hostname;
    worker.queueNames = queueNames;
    worker.maxConcurrency = maxConcurrency;
    worker.version = version;
    worker.status = WorkerStatus.ACTIVE;
    worker.lastHeartbeat = new Date();

    await this.workerRepo.save(worker);

    // 2. Redis Hash mirror setup
    const redis = this.redisService.getClient();
    const redisKey = `worker:{${tenantId}}:${workerId}`;
    const now = Date.now().toString();

    await redis.hset(redisKey, {
      last_heartbeat: now,
      active_jobs: '0',
      hostname: hostname,
      queue_names: JSON.stringify(queueNames),
      status: 'ACTIVE',
    });

    // 3. Expire the key in 30 seconds as worker health tracking safety net
    await redis.expire(redisKey, 30);

    // 4. Generate Machine M2M token
    const token = this.jwtService.sign(
      {
        sub: workerId,
        tenantId,
        type: 'WORKER',
        jti: uuidv4(),
      },
      { expiresIn: '1h' },
    );

    return {
      ...worker,
      token,
    };
  }
}
