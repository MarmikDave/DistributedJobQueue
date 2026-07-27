import { Test, TestingModule } from '@nestjs/testing';
import { RbacGuard, Permission } from './rbac.guard';
import { Reflector } from '@nestjs/core';
import { ExecutionContext } from '@nestjs/common';

describe('RbacGuard', () => {
  let guard: RbacGuard;
  let reflector: Reflector;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RbacGuard,
        {
          provide: Reflector,
          useValue: {
            get: jest.fn(),
          },
        },
      ],
    }).compile();

    guard = module.get<RbacGuard>(RbacGuard);
    reflector = module.get<Reflector>(Reflector);
  });

  const createMockContext = (user: any): ExecutionContext => {
    return {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: jest.fn().mockReturnValue({
        getRequest: jest.fn().mockReturnValue({ user }),
      }),
    } as unknown as ExecutionContext;
  };

  it('should allow access if no permissions are required', () => {
    jest.spyOn(reflector, 'get').mockReturnValue(undefined);
    const context = createMockContext({ role: 'DEVELOPER' });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('should deny access if no user is present on the request', () => {
    jest.spyOn(reflector, 'get').mockReturnValue([Permission.CREATE_QUEUE]);
    const context = createMockContext(undefined);

    expect(guard.canActivate(context)).toBe(false);
  });

  it('should deny access to worker tokens on routes requiring user permissions', () => {
    jest.spyOn(reflector, 'get').mockReturnValue([Permission.CREATE_QUEUE]);
    const context = createMockContext({ id: 'worker-1', type: 'WORKER' });

    expect(guard.canActivate(context)).toBe(false);
  });

  it('should allow OWNER access to all permissions', () => {
    jest
      .spyOn(reflector, 'get')
      .mockReturnValue([
        Permission.MODIFY_TENANT_SETTINGS,
        Permission.CREATE_QUEUE,
      ]);
    const context = createMockContext({ role: 'OWNER' });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('should allow ADMIN access to CREATE_QUEUE but not MODIFY_TENANT_SETTINGS', () => {
    jest.spyOn(reflector, 'get').mockReturnValue([Permission.CREATE_QUEUE]);
    let context = createMockContext({ role: 'ADMIN' });
    expect(guard.canActivate(context)).toBe(true);

    jest
      .spyOn(reflector, 'get')
      .mockReturnValue([Permission.MODIFY_TENANT_SETTINGS]);
    context = createMockContext({ role: 'ADMIN' });
    expect(guard.canActivate(context)).toBe(false);
  });

  it('should allow DEVELOPER access to PAUSE_RESUME_QUEUE but not CREATE_QUEUE', () => {
    jest
      .spyOn(reflector, 'get')
      .mockReturnValue([Permission.PAUSE_RESUME_QUEUE]);
    let context = createMockContext({ role: 'DEVELOPER' });
    expect(guard.canActivate(context)).toBe(true);

    jest.spyOn(reflector, 'get').mockReturnValue([Permission.CREATE_QUEUE]);
    context = createMockContext({ role: 'DEVELOPER' });
    expect(guard.canActivate(context)).toBe(false);
  });

  it('should allow VIEWER access only to VIEW_JOBS_METRICS', () => {
    jest
      .spyOn(reflector, 'get')
      .mockReturnValue([Permission.VIEW_JOBS_METRICS]);
    let context = createMockContext({ role: 'VIEWER' });
    expect(guard.canActivate(context)).toBe(true);

    jest.spyOn(reflector, 'get').mockReturnValue([Permission.ENQUEUE_JOB]);
    context = createMockContext({ role: 'VIEWER' });
    expect(guard.canActivate(context)).toBe(false);
  });
});
