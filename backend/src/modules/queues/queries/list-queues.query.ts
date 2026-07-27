export class ListQueuesQuery {
  constructor(
    public readonly tenantId: string,
    public readonly status?: 'active' | 'paused' | 'deleted',
  ) {}
}
