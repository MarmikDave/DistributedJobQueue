import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In } from 'typeorm';
import * as crypto from 'crypto';
import { RotateTenantKeyCommand } from '../commands/rotate-tenant-key.command';
import { Tenant } from '../../../infrastructure/database/entities/tenant.entity';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { DeadLetterJob } from '../../../infrastructure/database/entities/dead-letter-job.entity';
import { EncryptionService } from '../../../infrastructure/auth/encryption.service';
import { NotFoundException, BadRequestException, Logger } from '@nestjs/common';

@CommandHandler(RotateTenantKeyCommand)
export class RotateTenantKeyCommandHandler implements ICommandHandler<RotateTenantKeyCommand> {
  private readonly logger = new Logger(RotateTenantKeyCommandHandler.name);

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    @InjectRepository(DeadLetterJob)
    private readonly dlqRepo: Repository<DeadLetterJob>,
    private readonly encryptionService: EncryptionService,
    private readonly dataSource: DataSource,
  ) {}

  async execute(
    command: RotateTenantKeyCommand,
  ): Promise<{ success: boolean }> {
    const { tenantId } = command;

    // 1. Fetch Tenant
    const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException(`Tenant with ID ${tenantId} not found`);
    }

    const oldKey = tenant.encryptionKey;
    const newKey = crypto.randomBytes(32).toString('hex');

    // 2. Load all active jobs
    const activeJobs = await this.jobRepo.find({
      where: {
        tenantId,
        status: In([
          JobStatus.QUEUED,
          JobStatus.DELAYED,
          JobStatus.PROCESSING,
          JobStatus.RETRY_SCHEDULED,
          JobStatus.RESERVED,
        ]),
      },
    });

    // 3. Load all dead letter jobs
    const deadLetterJobs = await this.dlqRepo.find({
      where: { tenantId },
    });

    // 4. Perform re-encryption within a transaction
    await this.dataSource.transaction(async (manager) => {
      // Re-encrypt active jobs
      for (const job of activeJobs) {
        let payload = job.payload;
        if (payload && payload._isEncrypted === true) {
          if (!oldKey) {
            throw new BadRequestException(
              `Cannot decrypt encrypted job ${job.id} because tenant has no encryption key`,
            );
          }
          try {
            // Decrypt with old key
            payload = this.encryptionService.decrypt(payload, oldKey);
          } catch (err: any) {
            this.logger.error(
              `Failed to decrypt job ${job.id} with old key: ${err.message}`,
            );
            throw new BadRequestException(
              `Failed to decrypt job ${job.id} with old key: ${err.message}`,
            );
          }
        }
        // Encrypt with new key
        job.payload = this.encryptionService.encrypt(payload, newKey);
        await manager.save(job);
      }

      // Re-encrypt dead letter jobs
      for (const dlq of deadLetterJobs) {
        let payload = dlq.payload;
        if (payload && payload._isEncrypted === true) {
          if (!oldKey) {
            throw new BadRequestException(
              `Cannot decrypt encrypted DLQ job ${dlq.id} because tenant has no encryption key`,
            );
          }
          try {
            // Decrypt with old key
            payload = this.encryptionService.decrypt(payload, oldKey);
          } catch (err: any) {
            this.logger.error(
              `Failed to decrypt DLQ job ${dlq.id} with old key: ${err.message}`,
            );
            throw new BadRequestException(
              `Failed to decrypt DLQ job ${dlq.id} with old key: ${err.message}`,
            );
          }
        }
        // Encrypt with new key
        dlq.payload = this.encryptionService.encrypt(payload, newKey);
        await manager.save(dlq);
      }

      // Update tenant key
      tenant.encryptionKey = newKey;
      await manager.save(tenant);
    });

    this.logger.log(
      `Successfully rotated encryption key for tenant ${tenantId}`,
    );
    return { success: true };
  }
}
