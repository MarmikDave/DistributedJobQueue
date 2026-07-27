import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { AuditService } from '../../modules/audit/audit.service';
import { AuditMetadata } from './audit.decorator';
import { DataSource } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly auditService: AuditService,
    private readonly dataSource: DataSource,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<any>> {
    const auditMeta = this.reflector.get<AuditMetadata>(
      'audit',
      context.getHandler(),
    );
    if (!auditMeta) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) {
      return next.handle();
    }

    const { action, resourceType } = auditMeta;
    const tenantId = user.tenantId;
    let beforeState: any = null;

    try {
      if (
        action.startsWith('UPDATE') ||
        action.startsWith('DELETE') ||
        action.startsWith('PAUSE') ||
        action.startsWith('RESUME') ||
        action.startsWith('CANCEL') ||
        action.startsWith('RETRY') ||
        action.startsWith('ROTATE')
      ) {
        const resourceId =
          request.params.id || request.params.jobId || request.params.workerId;
        if (resourceId) {
          const entityManager = this.dataSource.manager;
          let entityName = '';
          if (resourceType === 'QUEUE') entityName = 'Queue';
          else if (resourceType === 'JOB') entityName = 'Job';
          else if (resourceType === 'USER') entityName = 'User';
          else if (resourceType === 'WORKER') entityName = 'Worker';
          else if (resourceType === 'TENANT') entityName = 'Tenant';

          if (entityName) {
            beforeState = await entityManager.findOne(entityName, {
              where: { id: resourceId, tenantId },
            });
            if (beforeState && resourceType === 'USER') {
              const { passwordHash, ...rest } = beforeState;
              beforeState = rest;
            }
          }
        }
      }
    } catch (err: any) {
      this.logger.warn(`Failed to capture beforeState: ${err.message}`);
    }

    return next.handle().pipe(
      tap(async (response) => {
        let resourceId =
          request.params.id || request.params.jobId || request.params.workerId;
        if (!resourceId && response) {
          resourceId =
            response.queueId ||
            response.jobId ||
            response.id ||
            response.workerId;
        }

        let afterState: any = null;
        try {
          if (
            action.startsWith('CREATE') ||
            action.startsWith('UPDATE') ||
            action.startsWith('PAUSE') ||
            action.startsWith('RESUME') ||
            action.startsWith('ROTATE')
          ) {
            if (resourceId) {
              const entityManager = this.dataSource.manager;
              let entityName = '';
              if (resourceType === 'QUEUE') entityName = 'Queue';
              else if (resourceType === 'JOB') entityName = 'Job';
              else if (resourceType === 'USER') entityName = 'User';
              else if (resourceType === 'WORKER') entityName = 'Worker';
              else if (resourceType === 'TENANT') entityName = 'Tenant';

              if (entityName) {
                // If tenant key rotation, search by tenantId since resourceId could be tenantId itself
                const queryId =
                  resourceType === 'TENANT' ? tenantId : resourceId;
                afterState = await entityManager.findOne(entityName, {
                  where: { id: queryId },
                });
                if (afterState && resourceType === 'USER') {
                  const { passwordHash, ...rest } = afterState;
                  afterState = rest;
                }
              }
            }
          } else if (
            action.startsWith('DELETE') ||
            action.startsWith('CANCEL')
          ) {
            afterState = { deleted: true };
          }
        } catch (err: any) {
          this.logger.warn(`Failed to capture afterState: ${err.message}`);
        }

        try {
          const ipAddress =
            request.ip ||
            request.headers['x-forwarded-for'] ||
            request.socket.remoteAddress ||
            null;
          const userAgent = request.headers['user-agent'] || null;

          await this.auditService.create({
            id: uuidv4(),
            tenantId,
            actorId: user.id || user.sub || 'unknown',
            actorEmail: user.email || 'machine-worker',
            action,
            resourceType,
            resourceId: resourceId || tenantId || 'unknown',
            beforeState: beforeState
              ? JSON.parse(JSON.stringify(beforeState))
              : null,
            afterState: afterState
              ? JSON.parse(JSON.stringify(afterState))
              : null,
            ipAddress:
              typeof ipAddress === 'string' ? ipAddress.slice(0, 45) : null,
            userAgent:
              typeof userAgent === 'string' ? userAgent.slice(0, 500) : null,
          });
        } catch (err: any) {
          const msg: string = err?.message ?? '';
          const isClosing =
            msg.includes('Connection is not established') ||
            msg.includes('has been closed') ||
            msg.includes('PromisePoolConnection') ||
            msg.includes('Connection is closed') ||
            msg.includes('Pool is closed') ||
            msg.includes("Can't add new command when connection is in closed state");
          if (isClosing) {
            this.logger.warn(`Skipped audit log (connection closing): ${msg}`);
          } else {
            this.logger.error(
              `Failed to create audit log entry: ${err.message}`,
              err.stack,
            );
          }
        }
      }),
    );
  }
}
