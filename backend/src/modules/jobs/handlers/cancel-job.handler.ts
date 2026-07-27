import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CancelJobCommand } from '../commands/cancel-job.command';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { JobCancelledEvent } from '../events/job-events';
import { NotFoundException, ConflictException } from '@nestjs/common';

@CommandHandler(CancelJobCommand)
export class CancelJobHandler implements ICommandHandler<CancelJobCommand> {
  constructor(
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    private readonly redisService: RedisService,
    private readonly eventBus: EventBus,
  ) {}

  async execute(command: CancelJobCommand): Promise<void> {
    const { tenantId, jobId, cancelledBy } = command;

    const job = await this.jobRepo.findOne({
      where: { id: jobId, tenantId },
      relations: { queue: true },
    });

    if (!job) {
      throw new NotFoundException({
        error: {
          code: 'JOB_NOT_FOUND',
          statusCode: 404,
          message: `Job with ID ${jobId} not found`,
        },
      });
    }

    if (job.status === JobStatus.PROCESSING) {
      throw new ConflictException({
        error: {
          code: 'JOB_ALREADY_PROCESSING',
          statusCode: 409,
          message: 'Cannot cancel a job that is currently processing.',
        },
      });
    }

    if (![JobStatus.QUEUED, JobStatus.DELAYED].includes(job.status)) {
      throw new ConflictException({
        error: {
          code: 'JOB_NOT_CANCELLABLE',
          statusCode: 409,
          message: `Cannot cancel a job in ${job.status} state.`,
        },
      });
    }

    const originalStatus = job.status;

    // Update status in MySQL
    await this.jobRepo.update(
      { id: jobId, tenantId, version: job.version },
      { status: JobStatus.CANCELLED, version: job.version + 1 },
    );

    // If it was delayed, remove from Redis delayed ZSET
    if (originalStatus === JobStatus.DELAYED && job.queue) {
      const redis = this.redisService.getClient();
      await redis.zrem(`delayed:{${tenantId}:${job.queue.name}}`, jobId);
    }

    this.eventBus.publish(new JobCancelledEvent(tenantId, jobId, cancelledBy));
  }
}
