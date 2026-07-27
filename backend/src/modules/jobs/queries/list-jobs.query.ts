import { ListJobsDto } from '../dto/jobs.dto';

export class ListJobsQuery {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly filter: ListJobsDto,
  ) {}
}
