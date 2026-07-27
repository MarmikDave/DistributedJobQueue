export class RetryDLQJobCommand {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly modifiedPayload?: any,
    public readonly retriedBy?: string,
  ) {}
}
