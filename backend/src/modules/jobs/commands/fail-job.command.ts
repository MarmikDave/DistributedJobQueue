export class FailJobCommand {
  constructor(
    public readonly tenantId: string,
    public readonly jobId: string,
    public readonly workerId: string,
    public readonly streamMessageId: string,
    public readonly streamTier: 'high' | 'normal' | 'low',
    public readonly queueName: string,
    public readonly error: Error,
    public readonly durationMs: number,
  ) {}
}
