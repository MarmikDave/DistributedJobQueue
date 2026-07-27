import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { RedisModule } from '../infrastructure/redis/redis.module';
import { WorkersModule } from '../modules/workers/workers.module';
import { JobsModule } from '../modules/jobs/jobs.module';
import { WorkerRegistryService } from './worker-registry.service';
import { HeartbeatService } from './heartbeat.service';
import { JobExecutor } from './job-executor';
import { WorkerRunner } from './worker.runner';
import { EncryptionModule } from '../infrastructure/auth/encryption.module';

import { ScheduleModule } from '@nestjs/schedule';

@Module({
  imports: [
    CqrsModule,
    ScheduleModule.forRoot(),
    DatabaseModule,
    RedisModule,
    WorkersModule,
    JobsModule,
    EncryptionModule,
  ],
  providers: [
    WorkerRegistryService,
    HeartbeatService,
    JobExecutor,
    WorkerRunner,
  ],
})
export class WorkerModule {}
