export class QueueCreatedEvent {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly name: string,
  ) {}
}
