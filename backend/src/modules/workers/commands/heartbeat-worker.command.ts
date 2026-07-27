export class HeartbeatWorkerCommand {
  constructor(
    public readonly tenantId: string,
    public readonly workerId: string,
    public readonly activeJobsCount: number,
  ) {}
}
