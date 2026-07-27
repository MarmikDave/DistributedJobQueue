import { SetMetadata } from '@nestjs/common';

export interface AuditMetadata {
  action: string;
  resourceType: 'QUEUE' | 'JOB' | 'USER' | 'WORKER' | 'TENANT';
}

export const Audit = (
  action: string,
  resourceType: 'QUEUE' | 'JOB' | 'USER' | 'WORKER' | 'TENANT',
) => SetMetadata('audit', { action, resourceType });
