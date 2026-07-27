import { QueryHandler, IQueryHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull } from 'typeorm';
import { GetQueueByIdQuery } from '../queries/get-queue-by-id.query';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import { NotFoundException } from '@nestjs/common';

@QueryHandler(GetQueueByIdQuery)
export class GetQueueByIdQueryHandler implements IQueryHandler<GetQueueByIdQuery> {
  constructor(
    @InjectRepository(Queue)
    private readonly queueRepo: Repository<Queue>,
  ) {}

  async execute(query: GetQueueByIdQuery): Promise<Queue> {
    const { tenantId, queueId } = query;
    const queue = await this.queueRepo.findOne({
      where: { id: queueId, tenantId, deletedAt: IsNull() },
    });

    if (!queue) {
      throw new NotFoundException(`Queue with ID ${queueId} not found`);
    }

    return queue;
  }
}
