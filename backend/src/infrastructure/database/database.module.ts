import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { getDatabaseConfig } from '../../config/database.config';
import { Tenant } from './entities/tenant.entity';
import { User } from './entities/user.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { Queue } from './entities/queue.entity';
import { Job } from './entities/job.entity';
import { JobAttempt } from './entities/job-attempt.entity';
import { Worker } from './entities/worker.entity';
import { DeadLetterJob } from './entities/dead-letter-job.entity';
import { RateLimitRule } from './entities/rate-limit-rule.entity';
import { AuditLog } from './entities/audit-log.entity';

const entities = [
  Tenant,
  User,
  RefreshToken,
  Queue,
  Job,
  JobAttempt,
  Worker,
  DeadLetterJob,
  RateLimitRule,
  AuditLog,
];

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => getDatabaseConfig(),
    }),
    TypeOrmModule.forFeature(entities),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
