import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MarkJobReservedCommand } from '../commands/mark-job-reserved.command';
import {
  Job,
  JobStatus,
} from '../../../infrastructure/database/entities/job.entity';
import { ConflictException, NotFoundException } from '@nestjs/common';

@CommandHandler(MarkJobReservedCommand)
export class MarkJobReservedCommandHandler implements ICommandHandler<MarkJobReservedCommand> {
  constructor(
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
  ) {}

  async execute(command: MarkJobReservedCommand): Promise<void> {
    const { tenantId, jobId, workerId } = command;

    // 1. Fetch Job
    const job = await this.jobRepo.findOne({
      where: { id: jobId, tenantId },
    });

    if (!job) {
      throw new NotFoundException(`Job with ID ${jobId} not found`);
    }

    // 2. Transition from QUEUED or RETRY_SCHEDULED to RESERVED
    const updateResult = await this.jobRepo
      .createQueryBuilder()
      .update(Job)
      .set({
        status: JobStatus.RESERVED,
        workerId: workerId,
        version: () => 'version + 1',
      })
      .where('id = :jobId', { jobId })
      .andWhere('tenant_id = :tenantId', { tenantId })
      .andWhere('status IN (:...statuses)', {
        statuses: [JobStatus.QUEUED, JobStatus.RETRY_SCHEDULED],
      })
      .execute();

    if (updateResult.affected === 0) {
      throw new ConflictException(
        `Job ${jobId} was already claimed or is not in QUEUED/RETRY_SCHEDULED state.`,
      );
    }
  }
}
