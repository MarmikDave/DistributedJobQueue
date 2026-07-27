export class CompleteJobCommand {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly workerId: string,
    public readonly streamMessageId: string,
    public readonly streamTier: 'high' | 'normal' | 'low',
    public readonly queueName: string,
    public readonly result: Record<string, unknown> | null,
    public readonly durationMs: number,
  ) {}
}
