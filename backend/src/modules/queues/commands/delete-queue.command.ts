export class DeleteQueueCommand {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly deletedBy: string,
  ) {}
}
