import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../../infrastructure/database/entities/tenant.entity';
import { Job } from '../../infrastructure/database/entities/job.entity';
import { DeadLetterJob } from '../../infrastructure/database/entities/dead-letter-job.entity';
import { EncryptionModule } from '../../infrastructure/auth/encryption.module';
import { TenantsController } from './tenants.controller';
import { RotateTenantKeyCommandHandler } from './handlers/rotate-tenant-key.handler';

@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([Tenant, Job, DeadLetterJob]),
    EncryptionModule,
  ],
  controllers: [TenantsController],
  providers: [RotateTenantKeyCommandHandler],
})
export class TenantsModule {}
