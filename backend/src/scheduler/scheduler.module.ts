import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseModule } from '../infrastructure/database/database.module';
import { RedisModule } from '../infrastructure/redis/redis.module';
import { Tenant } from '../infrastructure/database/entities/tenant.entity';
import { Queue } from '../infrastructure/database/entities/queue.entity';
import { Job } from '../infrastructure/database/entities/job.entity';
import { Worker } from '../infrastructure/database/entities/worker.entity';
import { LeaderElectionService } from './leader-election.service';
import { MetricsService } from './metrics.service';
import { DelayedJobScheduler } from './delayed-job.scheduler';
import { WorkerHealthScheduler } from './worker-health.scheduler';
import { PriorityAgingScheduler } from './priority-aging.scheduler';
import { StreamTrimScheduler } from './stream-trim.scheduler';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    CqrsModule,
    DatabaseModule,
    RedisModule,
    TypeOrmModule.forFeature([Tenant, Queue, Job, Worker]),
  ],
  providers: [
    LeaderElectionService,
    MetricsService,
    DelayedJobScheduler,
    WorkerHealthScheduler,
    PriorityAgingScheduler,
    StreamTrimScheduler,
  ],
  exports: [LeaderElectionService, MetricsService],
})
export class SchedulerModule {}
