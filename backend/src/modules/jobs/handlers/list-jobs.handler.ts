import { IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ListJobsQuery } from '../queries/list-jobs.query';
import { Job } from '../../../infrastructure/database/entities/job.entity';

@QueryHandler(ListJobsQuery)
export class ListJobsHandler implements IQueryHandler<ListJobsQuery> {
  constructor(
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
  ) {}

  async execute(query: ListJobsQuery) {
    const { tenantId, queueId, filter } = query;
    const { status, from, to, page = 1, limit = 50 } = filter;

    const safeLimit = Math.min(limit, 200);

    const qb = this.jobRepo
      .createQueryBuilder('j')
      .where('j.tenantId = :tenantId', { tenantId })
      .orderBy('j.createdAt', 'DESC')
      .skip((page - 1) * safeLimit)
      .take(safeLimit);

    if (queueId) {
      qb.andWhere('j.queueId = :queueId', { queueId });
    }
    if (status) {
      qb.andWhere('j.status = :status', { status });
    }
    if (from) {
      qb.andWhere('j.createdAt >= :from', { from: new Date(from) });
    }
    if (to) {
      qb.andWhere('j.createdAt <= :to', { to: new Date(to) });
    }

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      total,
      page,
      limit: safeLimit,
    };
  }
}
