export class GetQueueMetricsQuery {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly timeRange: '1h' | '24h' | '7d',
  ) {}
}
