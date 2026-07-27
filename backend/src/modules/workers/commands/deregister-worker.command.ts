export class DeregisterWorkerCommand {
  constructor(
    public readonly tenantId: string,
    public readonly workerId: string,
  ) {}
}
