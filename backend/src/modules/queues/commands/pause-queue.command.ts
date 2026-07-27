export class PauseQueueCommand {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly pausedBy: string,
  ) {}
}
