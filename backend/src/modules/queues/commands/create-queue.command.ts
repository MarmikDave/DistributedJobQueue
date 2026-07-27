export class CreateQueueCommand {
  constructor(
    public readonly tenantId: string,
    public readonly name: string,
    public readonly maxConcurrency: number,
    public readonly defaultPriority: number,
    public readonly maxRetries: number,
    public readonly backoffType: 'fixed' | 'linear' | 'exponential',
    public readonly backoffBaseMs: number,
    public readonly backoffMaxMs: number,
    public readonly rateLimitRpm?: number,
    public readonly maxDepth?: number,
  ) {}
}
