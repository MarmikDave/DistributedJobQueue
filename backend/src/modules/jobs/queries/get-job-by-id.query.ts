export class GetJobByIdQuery {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
  ) {}
}
