export class JobEnqueuedEvent {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly queueId: string,
    public readonly queueName: string,
    public readonly priority: number,
    public readonly status: string,
    public readonly tier: 'high' | 'normal' | 'low',
  ) {}
}

export class JobStartedEvent {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly queueName: string,
    public readonly tier: 'high' | 'normal' | 'low',
    public readonly workerId: string,
    public readonly activeJobs: number,
  ) {}
}

export class JobCompletedEvent {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly queueName: string,
    public readonly durationMs: number,
    public readonly workerId: string,
    public readonly activeJobs: number,
    public readonly enqueuedAt: number,
  ) {}
}

export class JobFailedEvent {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly queueName: string,
    public readonly workerId: string,
    public readonly activeJobs: number,
    public readonly error: string,
  ) {}
}

export class JobMovedToDLQEvent {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly queueName: string,
  ) {}
}

export class JobRequeuedFromDLQEvent {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly queueName: string,
    public readonly requeuedBy: string,
  ) {}
}

export class DLQJobDeletedEvent {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly queueName: string,
  ) {}
}

export class JobCancelledEvent {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly cancelledBy: string,
  ) {}
}
