import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  UnauthorizedException,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { AsyncLocalStorage } from 'async_hooks';

// Thread-local context storage for tenant isolation
export const tenantContextStorage = new AsyncLocalStorage<
  Map<string, string>
>();

@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    let tenantId = request.user?.tenantId;

    if (!tenantId) {
      // Enforce strict claim-based isolation on protected flows
      const publicPaths = [
        '/auth/login',
        '/auth/register',
        '/auth/refresh',
        '/api/v1/auth/login',
        '/api/v1/auth/register',
        '/api/v1/auth/refresh',
        '/health',
        '/health-check',
        '/metrics',
      ];
      const isPublic =
        request.url === '/' || publicPaths.some((p) => request.url.includes(p));

      if (!isPublic) {
        throw new UnauthorizedException(
          'Tenant context requires authentication',
        );
      }

      tenantId = request.headers['x-tenant-id'] || 'default-tenant';
    }

    return new Observable((observer) => {
      tenantContextStorage.run(new Map([['tenantId', tenantId]]), () => {
        next.handle().subscribe(observer);
      });
    });
  }
}
