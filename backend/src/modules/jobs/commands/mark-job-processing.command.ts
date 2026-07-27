export class MarkJobProcessingCommand {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly workerId: string,
    public readonly attemptNum: number,
  ) {}
}
