import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GetDLQJobsQuery } from '../queries/get-dlq-jobs.query';
import { DeadLetterJob } from '../../../infrastructure/database/entities/dead-letter-job.entity';
import { Tenant } from '../../../infrastructure/database/entities/tenant.entity';
import { EncryptionService } from '../../../infrastructure/auth/encryption.service';

@QueryHandler(GetDLQJobsQuery)
export class GetDLQJobsQueryHandler implements IQueryHandler<GetDLQJobsQuery> {
  constructor(
    @InjectRepository(DeadLetterJob)
    private readonly dlqRepo: Repository<DeadLetterJob>,
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    private readonly encryptionService: EncryptionService,
  ) {}

  async execute(query: GetDLQJobsQuery) {
    const { tenantId, queueId, filter } = query;
    const { errorSearch, from, to, page = 1, limit = 50 } = filter;

    const qb = this.dlqRepo
      .createQueryBuilder('d')
      .where('d.tenantId = :tenantId', { tenantId })
      .orderBy('d.movedAt', 'DESC')
      .skip((page - 1) * Math.min(limit, 200))
      .take(Math.min(limit, 200));

    if (queueId) {
      qb.andWhere('d.queueId = :queueId', { queueId });
    }
    if (from) {
      qb.andWhere('d.movedAt >= :from', { from: new Date(from) });
    }
    if (to) {
      qb.andWhere('d.movedAt <= :to', { to: new Date(to) });
    }
    if (errorSearch) {
      qb.andWhere('d.lastError LIKE :errorSearch', {
        errorSearch: `%${errorSearch}%`,
      });
    }

    const [tenant, [items, total]] = await Promise.all([
      this.tenantRepo.findOne({ where: { id: tenantId } }),
      qb.getManyAndCount(),
    ]);

    const decryptedItems = items.map((d) => {
      let decryptedPayload = d.payload;
      if (d.payload && d.payload._isEncrypted && tenant?.encryptionKey) {
        try {
          decryptedPayload = this.encryptionService.decrypt(
            d.payload,
            tenant.encryptionKey,
          );
        } catch (_) {}
      }
      return {
        dlqId: d.id,
        jobId: d.jobId,
        payload: decryptedPayload,
        lastError: d.lastError,
        totalAttempts: d.totalAttempts,
        movedAt: d.movedAt,
        requeuedAt: d.requeuedAt,
        requeuedBy: d.requeuedBy,
      };
    });

    return {
      items: decryptedItems,
      total,
      page,
      limit,
    };
  }
}
