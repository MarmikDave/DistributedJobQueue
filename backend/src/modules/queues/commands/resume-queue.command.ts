export class ResumeQueueCommand {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
  ) {}
}
