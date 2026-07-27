import { UpdateQueueDto } from '../dto/queues.dto';

export class UpdateQueueCommand {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly dto: UpdateQueueDto,
  ) {}
}
