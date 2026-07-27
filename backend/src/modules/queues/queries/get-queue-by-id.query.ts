export class GetQueueByIdQuery {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
  ) {}
}
