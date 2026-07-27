export class RotateTenantKeyCommand {
  constructor(
    public readonly tenantId: string,
    public readonly actorId: string,
  ) {}
}
