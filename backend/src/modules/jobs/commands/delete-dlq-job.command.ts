export class DeleteDLQJobCommand {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
  ) {}
}
