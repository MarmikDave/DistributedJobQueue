import {
  Injectable,
  CanActivate,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export enum Permission {
  CREATE_QUEUE = 'CREATE_QUEUE',
  DELETE_QUEUE = 'DELETE_QUEUE',
  PAUSE_RESUME_QUEUE = 'PAUSE_RESUME_QUEUE',
  ENQUEUE_JOB = 'ENQUEUE_JOB',
  CANCEL_JOB = 'CANCEL_JOB',
  RETRY_DLQ_JOB = 'RETRY_DLQ_JOB',
  VIEW_JOBS_METRICS = 'VIEW_JOBS_METRICS',
  MANAGE_USERS = 'MANAGE_USERS',
  VIEW_AUDIT_LOGS = 'VIEW_AUDIT_LOGS',
  MODIFY_TENANT_SETTINGS = 'MODIFY_TENANT_SETTINGS',
}

export const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  OWNER: Object.values(Permission), // All permissions
  ADMIN: [
    Permission.CREATE_QUEUE,
    Permission.DELETE_QUEUE,
    Permission.PAUSE_RESUME_QUEUE,
    Permission.ENQUEUE_JOB,
    Permission.CANCEL_JOB,
    Permission.RETRY_DLQ_JOB,
    Permission.VIEW_JOBS_METRICS,
    Permission.MANAGE_USERS,
    Permission.VIEW_AUDIT_LOGS,
  ],
  DEVELOPER: [
    Permission.PAUSE_RESUME_QUEUE,
    Permission.ENQUEUE_JOB,
    Permission.CANCEL_JOB,
    Permission.RETRY_DLQ_JOB,
    Permission.VIEW_JOBS_METRICS,
  ],
  VIEWER: [Permission.VIEW_JOBS_METRICS],
};

export const Permissions = (...permissions: Permission[]) =>
  SetMetadata('permissions', permissions);

@Injectable()
export class RbacGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    let required = this.reflector.get<Permission[]>(
      'permissions',
      context.getHandler(),
    );
    if (!required) {
      required = this.reflector.get<Permission[]>(
        'permissions',
        context.getClass(),
      );
    }
    console.log('RBAC Guard: Required permissions =', required);
    if (!required) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    console.log('RBAC Guard: Request user =', user);

    // Workers don't have user roles and cannot access user-only routes requiring permissions
    if (!user || user.type === 'WORKER') {
      console.log('RBAC Guard: Rejecting request (no user or worker type)');
      return false;
    }

    const userPermissions = ROLE_PERMISSIONS[user.role] ?? [];
    const isAllowed = required.every((p) => userPermissions.includes(p));
    console.log('RBAC Guard: Result =', isAllowed);
    return isAllowed;
  }
}
