import { Injectable, Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { RegisterWorkerCommand } from '../modules/workers/commands/register-worker.command';
import { DeregisterWorkerCommand } from '../modules/workers/commands/deregister-worker.command';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from '../infrastructure/database/entities/tenant.entity';
import * as os from 'os';

@Injectable()
export class WorkerRegistryService {
  private readonly logger = new Logger(WorkerRegistryService.name);

  constructor(
    private readonly commandBus: CommandBus,
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
  ) {}

  async getTenantIds(): Promise<string[]> {
    const envTenant = process.env.TENANT_ID;
    if (envTenant && envTenant !== 'all') {
      return [envTenant];
    }
    const tenants = await this.tenantRepo.find({ where: { isActive: true } });
    return tenants.map((t) => t.id);
  }

  async register(workerId: string): Promise<void> {
    const queueNamesString = process.env.WORKER_QUEUES || 'email';
    const queueNames = queueNamesString
      .split(',')
      .map((q) => q.trim())
      .filter((q) => q.length > 0);
    const maxConcurrency = parseInt(
      process.env.WORKER_MAX_CONCURRENCY || '5',
      10,
    );
    const version = process.env.WORKER_VERSION || '1.0.0';

    const tenantIds = await this.getTenantIds();
    this.logger.log(
      `Registering worker ${workerId} for tenants: [${tenantIds.join(', ')}] [queues: ${queueNames.join(', ')}]`,
    );

    for (const tenantId of tenantIds) {
      try {
        await this.commandBus.execute(
          new RegisterWorkerCommand(
            tenantId,
            workerId,
            os.hostname(),
            queueNames,
            maxConcurrency,
            version,
          ),
        );
      } catch (err: any) {
        this.logger.error(
          `Failed to register worker for tenant ${tenantId}: ${err.message}`,
        );
      }
    }
  }

  async deregister(workerId: string): Promise<void> {
    const tenantIds = await this.getTenantIds();
    this.logger.log(
      `Deregistering worker ${workerId} from tenants: [${tenantIds.join(', ')}]`,
    );

    for (const tenantId of tenantIds) {
      try {
        await this.commandBus.execute(
          new DeregisterWorkerCommand(tenantId, workerId),
        );
      } catch (err: any) {
        this.logger.error(
          `Failed to deregister worker for tenant ${tenantId}: ${err.message}`,
        );
      }
    }
  }
}
