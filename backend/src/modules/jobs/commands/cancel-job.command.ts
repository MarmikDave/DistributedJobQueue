export class CancelJobCommand {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly cancelledBy: string,
  ) {}
}
