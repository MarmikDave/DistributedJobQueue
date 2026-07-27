export class MarkJobReservedCommand {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly workerId: string,
  ) {}
}
