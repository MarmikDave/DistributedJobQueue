import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  HttpCode,
  BadRequestException,
  HttpException,
  HttpStatus,
  UseGuards,
  UsePipes,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Audit } from '../../infrastructure/auth/audit.decorator';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { TenantId, CurrentUser } from '../../infrastructure/auth/decorators';
import {
  GetDLQJobsDto,
  RetryDLQJobDto,
  BulkRetryDto,
} from '../jobs/dto/dlq-jobs.dto';
import { GetDLQJobsQuery } from '../jobs/queries/get-dlq-jobs.query';
import { RetryDLQJobCommand } from '../jobs/commands/retry-dlq-job.command';
import { DeleteDLQJobCommand } from '../jobs/commands/delete-dlq-job.command';
import { DLQService } from '../jobs/services/dlq.service';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { JwtAuthGuard } from '../../infrastructure/auth/jwt-auth.guard';
import {
  RbacGuard,
  Permissions,
  Permission,
} from '../../infrastructure/auth/rbac.guard';

import { CreateQueueDto, UpdateQueueDto } from './dto/queues.dto';
import { EnqueueJobDto, ListJobsDto } from '../jobs/dto/jobs.dto';
import { ListQueuesQuery } from './queries/list-queues.query';
import { CreateQueueCommand } from './commands/create-queue.command';
import { GetQueueByIdQuery } from './queries/get-queue-by-id.query';
import { UpdateQueueCommand } from './commands/update-queue.command';
import { DeleteQueueCommand } from './commands/delete-queue.command';
import { PauseQueueCommand } from './commands/pause-queue.command';
import { ResumeQueueCommand } from './commands/resume-queue.command';
import { GetQueueMetricsQuery } from './queries/get-queue-metrics.query';
import { EnqueueJobCommand } from '../jobs/commands/enqueue-job.command';
import { ListJobsQuery } from '../jobs/queries/list-jobs.query';
import { ValidatePayloadSizePipe } from '../../infrastructure/pipes/validate-payload-size.pipe';

@Controller('api/v1/queues')
@UseGuards(JwtAuthGuard, RbacGuard)
export class QueuesController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly dlqService: DLQService,
    private readonly redisService: RedisService,
  ) {}

  // GET /api/v1/queues
  @Get()
  @Permissions(Permission.VIEW_JOBS_METRICS)
  async listQueues(
    @TenantId() tenantId: string,
    @Query('status') status?: 'active' | 'paused' | 'deleted',
  ) {
    return this.queryBus.execute(new ListQueuesQuery(tenantId, status));
  }

  // POST /api/v1/queues
  @Post()
  @HttpCode(201)
  @Permissions(Permission.CREATE_QUEUE)
  @Audit('CREATE_QUEUE', 'QUEUE')
  async createQueue(@Body() dto: CreateQueueDto, @TenantId() tenantId: string) {
    return this.commandBus.execute(
      new CreateQueueCommand(
        tenantId,
        dto.name,
        dto.maxConcurrency ?? 5,
        dto.defaultPriority ?? 5,
        dto.maxRetries ?? 3,
        dto.backoffType ?? 'exponential',
        dto.backoffBaseMs ?? 1000,
        dto.backoffMaxMs ?? 60000,
        dto.rateLimitRpm,
        dto.maxDepth,
      ),
    );
  }

  // GET /api/v1/queues/:id
  @Get(':id')
  @Permissions(Permission.VIEW_JOBS_METRICS)
  async getQueue(
    @Param('id', ParseUUIDPipe) id: string,
    @TenantId() tenantId: string,
  ) {
    return this.queryBus.execute(new GetQueueByIdQuery(tenantId, id));
  }

  // PATCH /api/v1/queues/:id
  @Patch(':id')
  @Permissions(Permission.CREATE_QUEUE) // Admin/Owner only (same as create)
  @Audit('UPDATE_QUEUE', 'QUEUE')
  async updateQueue(
    @Param('id', ParseUUIDPipe) id: string,
    @TenantId() tenantId: string,
    @Body() dto: UpdateQueueDto,
  ) {
    return this.commandBus.execute(new UpdateQueueCommand(tenantId, id, dto));
  }

  // DELETE /api/v1/queues/:id
  @Delete(':id')
  @Permissions(Permission.DELETE_QUEUE)
  @Audit('DELETE_QUEUE', 'QUEUE')
  async deleteQueue(
    @Param('id', ParseUUIDPipe) id: string,
    @TenantId() tenantId: string,
    @CurrentUser() user: any,
  ) {
    return this.commandBus.execute(
      new DeleteQueueCommand(tenantId, id, user.id),
    );
  }

  // POST /api/v1/queues/:id/pause
  @Post(':id/pause')
  @HttpCode(200)
  @Permissions(Permission.PAUSE_RESUME_QUEUE)
  @Audit('PAUSE_QUEUE', 'QUEUE')
  async pauseQueue(
    @Param('id', ParseUUIDPipe) id: string,
    @TenantId() tenantId: string,
    @CurrentUser() user: any,
  ) {
    return this.commandBus.execute(
      new PauseQueueCommand(tenantId, id, user.id),
    );
  }

  // POST /api/v1/queues/:id/resume
  @Post(':id/resume')
  @HttpCode(200)
  @Permissions(Permission.PAUSE_RESUME_QUEUE)
  @Audit('RESUME_QUEUE', 'QUEUE')
  async resumeQueue(
    @Param('id', ParseUUIDPipe) id: string,
    @TenantId() tenantId: string,
  ) {
    return this.commandBus.execute(new ResumeQueueCommand(tenantId, id));
  }

  // GET /api/v1/queues/:id/metrics
  @Get(':id/metrics')
  @Permissions(Permission.VIEW_JOBS_METRICS)
  async getMetrics(
    @Param('id', ParseUUIDPipe) id: string,
    @TenantId() tenantId: string,
    @Query('timeRange') timeRange: '1h' | '24h' | '7d' = '1h',
  ) {
    return this.queryBus.execute(
      new GetQueueMetricsQuery(tenantId, id, timeRange),
    );
  }

  // POST /api/v1/queues/:id/jobs — Enqueue a job
  @Post(':id/jobs')
  @HttpCode(201)
  @Permissions(Permission.ENQUEUE_JOB)
  @UsePipes(ValidatePayloadSizePipe)
  @Audit('ENQUEUE_JOB', 'JOB')
  async enqueueJob(
    @Param('id', ParseUUIDPipe) queueId: string,
    @TenantId() tenantId: string,
    @Body() dto: EnqueueJobDto,
  ) {
    const scheduledAtDate = dto.scheduledAt
      ? new Date(dto.scheduledAt)
      : undefined;
    return this.commandBus.execute(
      new EnqueueJobCommand(
        tenantId,
        queueId,
        dto.payload,
        dto.priority ?? 5,
        dto.delayMs,
        scheduledAtDate,
        dto.ttlSeconds,
        dto.idempotencyKey,
        dto.maxAttempts,
        dto.cron,
        dto.timeoutSeconds,
      ),
    );
  }

  // GET /api/v1/queues/:id/jobs
  @Get(':id/jobs')
  @Permissions(Permission.VIEW_JOBS_METRICS)
  async listJobs(
    @Param('id', ParseUUIDPipe) queueId: string,
    @TenantId() tenantId: string,
    @Query() query: ListJobsDto,
  ) {
    return this.queryBus.execute(new ListJobsQuery(tenantId, queueId, query));
  }

  // GET /api/v1/queues/:id/dlq
  @Get(':id/dlq')
  @Permissions(Permission.VIEW_JOBS_METRICS)
  async getDLQ(
    @Param('id') queueId: string,
    @TenantId() tenantId: string,
    @Query() query: GetDLQJobsDto,
  ) {
    return this.queryBus.execute(new GetDLQJobsQuery(tenantId, queueId, query));
  }

  // POST /api/v1/queues/:id/dlq/:jobId/retry
  @Post(':id/dlq/:jobId/retry')
  @HttpCode(200)
  @Permissions(Permission.RETRY_DLQ_JOB)
  @Audit('RETRY_DLQ_JOB', 'JOB')
  async retryDLQJob(
    @Param('jobId') jobId: string,
    @TenantId() tenantId: string,
    @CurrentUser() user: any,
    @Body() dto?: RetryDLQJobDto,
  ) {
    return this.commandBus.execute(
      new RetryDLQJobCommand(tenantId, jobId, dto?.payload, user.id),
    );
  }

  // DELETE /api/v1/queues/:id/dlq/:jobId
  @Delete(':id/dlq/:jobId')
  @HttpCode(200)
  @Permissions(Permission.RETRY_DLQ_JOB)
  @Audit('DELETE_DLQ_JOB', 'JOB')
  async deleteDLQJob(
    @Param('jobId') jobId: string,
    @TenantId() tenantId: string,
  ) {
    return this.commandBus.execute(new DeleteDLQJobCommand(tenantId, jobId));
  }

  // POST /api/v1/queues/:id/dlq/bulk-retry
  @Post(':id/dlq/bulk-retry')
  @HttpCode(200)
  @Permissions(Permission.RETRY_DLQ_JOB)
  @Audit('BULK_RETRY_DLQ', 'QUEUE')
  async bulkRetry(
    @Param('id') queueId: string,
    @TenantId() tenantId: string,
    @CurrentUser() user: any,
    @Body() dto: BulkRetryDto,
  ) {
    if (dto.jobIds.length > 1000) {
      throw new BadRequestException(
        'Bulk retry is limited to 1,000 jobs per request',
      );
    }

    await this.checkBulkRetryRateLimit(tenantId);
    return this.dlqService.bulkRetry(tenantId, queueId, dto.jobIds, user.id);
  }

  private async checkBulkRetryRateLimit(tenantId: string): Promise<void> {
    const redis = this.redisService.getClient();
    const key = `bulk-retry-limit:${tenantId}`;
    const count = await redis.incr(key);

    if (count === 1) {
      await redis.expire(key, 60);
    }

    if (count > 10) {
      throw new HttpException(
        'Bulk retry rate limit exceeded: max 10 requests/minute',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
