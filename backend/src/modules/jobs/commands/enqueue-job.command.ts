export class EnqueueJobCommand {
  constructor(
    public readonly tenantId: string,
    public readonly queueId: string,
    public readonly payload: Record<string, unknown>,
    public readonly priority: number,
    public readonly delayMs?: number,
    public readonly scheduledAt?: Date,
    public readonly ttlSeconds?: number,
    public readonly idempotencyKey?: string,
    public readonly maxAttempts?: number,
    public readonly cron?: string,
    public readonly timeoutSeconds?: number,
  ) {}
}
