export class PauseWorkerCommand {
  constructor(
    public readonly tenantId: string,
    public readonly workerId: string,
  ) {}
}
