export class WorkerHeartbeatEvent {
  constructor(
    public readonly tenantId: string,
    public readonly workerId: string,
    public readonly queueNames: string[],
    public readonly activeJobs: number,
  ) {}
}

export class WorkerStaleEvent {
  constructor(
    public readonly tenantId: string,
    public readonly workerId: string,
    public readonly queueNames?: string[],
    public readonly recoveredJobsCount?: number,
  ) {}
}
