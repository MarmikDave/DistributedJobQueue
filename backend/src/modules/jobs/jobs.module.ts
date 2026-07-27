import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Job } from '../../infrastructure/database/entities/job.entity';
import { Queue } from '../../infrastructure/database/entities/queue.entity';
import { Tenant } from '../../infrastructure/database/entities/tenant.entity';
import { RateLimitRule } from '../../infrastructure/database/entities/rate-limit-rule.entity';
import { JobAttempt } from '../../infrastructure/database/entities/job-attempt.entity';
import { DeadLetterJob } from '../../infrastructure/database/entities/dead-letter-job.entity';
import { EnqueueJobCommandHandler } from './handlers/enqueue-job.handler';
import { MarkJobProcessingCommandHandler } from './handlers/mark-job-processing.handler';
import { MarkJobReservedCommandHandler } from './handlers/mark-job-reserved.handler';
import { CompleteJobCommandHandler } from './handlers/complete-job.handler';
import { FailJobCommandHandler } from './handlers/fail-job.handler';
import { RetryDLQJobCommandHandler } from './handlers/retry-dlq-job.handler';
import { DeleteDLQJobCommandHandler } from './handlers/delete-dlq-job.handler';
import { GetDLQJobsQueryHandler } from './handlers/get-dlq-jobs.handler';
import { CancelJobHandler } from './handlers/cancel-job.handler';
import { GetJobByIdHandler } from './handlers/get-job-by-id.handler';
import { ListJobsHandler } from './handlers/list-jobs.handler';
import { DLQService } from './services/dlq.service';
import { JobsController } from './jobs.controller';

@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([
      Job,
      Queue,
      Tenant,
      RateLimitRule,
      JobAttempt,
      DeadLetterJob,
    ]),
  ],
  controllers: [JobsController],
  providers: [
    EnqueueJobCommandHandler,
    MarkJobReservedCommandHandler,
    MarkJobProcessingCommandHandler,
    CompleteJobCommandHandler,
    FailJobCommandHandler,
    RetryDLQJobCommandHandler,
    DeleteDLQJobCommandHandler,
    GetDLQJobsQueryHandler,
    CancelJobHandler,
    GetJobByIdHandler,
    ListJobsHandler,
    DLQService,
  ],
  exports: [DLQService],
})
export class JobsModule {}
