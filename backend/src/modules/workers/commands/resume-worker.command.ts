export class ResumeWorkerCommand {
  constructor(
    public readonly tenantId: string,
    public readonly workerId: string,
  ) {}
}
