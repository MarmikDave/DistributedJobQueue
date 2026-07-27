import { QueryHandler, IQueryHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, Not } from 'typeorm';
import { ListQueuesQuery } from '../queries/list-queues.query';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';

@QueryHandler(ListQueuesQuery)
export class ListQueuesQueryHandler implements IQueryHandler<ListQueuesQuery> {
  constructor(
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
  ) {}

  async execute(query: ListQueuesQuery): Promise<Queue[]> {
    const { tenantId, status } = query;
    const where: any = { tenantId };

    if (status === 'deleted') {
      where.deletedAt = Not(IsNull());
    } else {
      where.deletedAt = IsNull();
      if (status === 'paused') {
        where.paused = true;
      } else if (status === 'active') {
        where.paused = false;
      }
    }

    return this.queueRepo.find({ where, order: { name: 'ASC' } });
  }
}
