import { GetDLQJobsDto } from '../dto/dlq-jobs.dto';

export class GetDLQJobsQuery {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly filter: GetDLQJobsDto,
  ) {}
}
