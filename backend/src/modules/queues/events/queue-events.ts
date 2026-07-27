export class QueuePausedEvent {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly queueName: string,
    public readonly pausedBy: string,
  ) {}
}

export class QueueResumedEvent {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly queueName: string,
  ) {}
}

export class QueueDeletedEvent {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly deletedBy: string,
  ) {}
}

export class QueueDepthUpdateEvent {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly queueName: string,
    public readonly depth: number,
  ) {}
}
