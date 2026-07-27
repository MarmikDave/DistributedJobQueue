import { QueryHandler, IQueryHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GetJobByIdQuery } from '../queries/get-job-by-id.query';
import { Job } from '../../../infrastructure/database/entities/job.entity';
import { JobAttempt } from '../../../infrastructure/database/entities/job-attempt.entity';
import { Tenant } from '../../../infrastructure/database/entities/tenant.entity';
import { EncryptionService } from '../../../infrastructure/auth/encryption.service';
import { NotFoundException } from '@nestjs/common';

@QueryHandler(GetJobByIdQuery)
export class GetJobByIdHandler implements IQueryHandler<GetJobByIdQuery> {
  constructor(
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    @InjectRepository(JobAttempt)
    private readonly jobAttemptRepo: Repository<JobAttempt>,
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    private readonly encryptionService: EncryptionService,
  ) {}

  async execute(query: GetJobByIdQuery) {
    const { tenantId, jobId } = query;

    const [job, tenant] = await Promise.all([
      this.jobRepo.findOne({
        where: { id: jobId, tenantId },
        relations: { queue: true },
      }),
      this.tenantRepo.findOne({ where: { id: tenantId } }),
    ]);

    if (!job) {
      throw new NotFoundException({
        error: {
          code: 'JOB_NOT_FOUND',
          statusCode: 404,
          message: `Job with ID ${jobId} not found`,
        },
      });
    }

    let decryptedPayload = job.payload;
    if (job.payload && job.payload._isEncrypted && tenant?.encryptionKey) {
      try {
        decryptedPayload = this.encryptionService.decrypt(
          job.payload,
          tenant.encryptionKey,
        );
      } catch (_) {}
    }

    const attempts = await this.jobAttemptRepo.find({
      where: { jobId, tenantId },
      order: { attemptNum: 'ASC' },
    });

    return {
      id: job.id,
      status: job.status,
      priority: job.priority,
      payload: decryptedPayload,
      result: job.result,
      queueName: job.queue ? job.queue.name : null,
      attempts: attempts.map((a) => ({
        attemptNum: a.attemptNum,
        status: a.status,
        startedAt: a.startedAt,
        completedAt: a.completedAt,
        durationMs: a.durationMs,
        errorMessage: a.errorMessage,
      })),
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      completedAt: job.completedAt,
    };
  }
}
