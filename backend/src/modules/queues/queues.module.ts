import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Queue } from '../../infrastructure/database/entities/queue.entity';
import { Tenant } from '../../infrastructure/database/entities/tenant.entity';
import { RateLimitRule } from '../../infrastructure/database/entities/rate-limit-rule.entity';
import { JobAttempt } from '../../infrastructure/database/entities/job-attempt.entity';
import { Worker } from '../../infrastructure/database/entities/worker.entity';
import { CreateQueueCommandHandler } from './handlers/create-queue.handler';
import { PauseQueueHandler } from './handlers/pause-queue.handler';
import { ResumeQueueHandler } from './handlers/resume-queue.handler';
import { DeleteQueueHandler } from './handlers/delete-queue.handler';
import { UpdateQueueHandler } from './handlers/update-queue.handler';
import { ListQueuesQueryHandler } from './handlers/list-queues.handler';
import { GetQueueByIdQueryHandler } from './handlers/get-queue-by-id.handler';
import { GetQueueMetricsHandler } from './handlers/get-queue-metrics.handler';
import { QueuesController } from './queues.controller';
import { DashboardController } from './dashboard.controller';
import { JobsModule } from '../jobs/jobs.module';

@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([Queue, Tenant, RateLimitRule, JobAttempt, Worker]),
    JobsModule,
  ],
  controllers: [QueuesController, DashboardController],
  providers: [
    CreateQueueCommandHandler,
    PauseQueueHandler,
    ResumeQueueHandler,
    DeleteQueueHandler,
    UpdateQueueHandler,
    ListQueuesQueryHandler,
    GetQueueByIdQueryHandler,
    GetQueueMetricsHandler,
  ],
})
export class QueuesModule {}
