export class RegisterWorkerCommand {
  constructor(
    public readonly tenantId: string,
    public readonly workerId: string,
    public readonly hostname: string,
    public readonly queueNames: string[],
    public readonly maxConcurrency: number,
    public readonly version: string,
  ) {}
}
