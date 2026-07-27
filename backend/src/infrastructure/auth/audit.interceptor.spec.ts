import { Test, TestingModule } from '@nestjs/testing';
import { AuditInterceptor } from './audit.interceptor';
import { Reflector } from '@nestjs/core';
import { AuditService } from '../../modules/audit/audit.service';
import { DataSource } from 'typeorm';
import { ExecutionContext, CallHandler } from '@nestjs/common';
import { of } from 'rxjs';

describe('AuditInterceptor', () => {
  let interceptor: AuditInterceptor;
  let reflector: Reflector;
  let auditService: AuditService;
  let dataSource: DataSource;

  const mockEntityManager = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuditInterceptor,
        {
          provide: Reflector,
          useValue: {
            get: jest.fn(),
          },
        },
        {
          provide: AuditService,
          useValue: {
            create: jest.fn(),
          },
        },
        {
          provide: DataSource,
          useValue: {
            manager: mockEntityManager,
          },
        },
      ],
    }).compile();

    interceptor = module.get<AuditInterceptor>(AuditInterceptor);
    reflector = module.get<Reflector>(Reflector);
    auditService = module.get<AuditService>(AuditService);
    dataSource = module.get<DataSource>(DataSource);

    jest.clearAllMocks();
  });

  const createMockContext = (
    user: any,
    params: any = {},
    body: any = {},
    headers: any = {},
  ): ExecutionContext => {
    return {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: jest.fn().mockReturnValue({
        getRequest: jest.fn().mockReturnValue({
          user,
          params,
          body,
          headers,
          ip: '127.0.0.1',
        }),
      }),
    } as unknown as ExecutionContext;
  };

  const mockCallHandler: CallHandler = {
    handle: () => of({ success: true, queueId: 'queue-123' }),
  };

  it('should pass through if no audit metadata is present', async () => {
    jest.spyOn(reflector, 'get').mockReturnValue(undefined);
    const context = createMockContext({
      id: 'user-1',
      email: 'user@test.com',
      tenantId: 'tenant-1',
    });

    const result$ = await interceptor.intercept(context, mockCallHandler);
    const res = await result$.toPromise();

    expect(res).toEqual({ success: true, queueId: 'queue-123' });
    expect(auditService.create).not.toHaveBeenCalled();
  });

  it('should pass through if no user is present in the request', async () => {
    jest
      .spyOn(reflector, 'get')
      .mockReturnValue({ action: 'CREATE_QUEUE', resourceType: 'QUEUE' });
    const context = createMockContext(undefined);

    const result$ = await interceptor.intercept(context, mockCallHandler);
    const res = await result$.toPromise();

    expect(res).toEqual({ success: true, queueId: 'queue-123' });
    expect(auditService.create).not.toHaveBeenCalled();
  });

  it('should capture audit log on CREATE action', async () => {
    jest
      .spyOn(reflector, 'get')
      .mockReturnValue({ action: 'CREATE_QUEUE', resourceType: 'QUEUE' });
    const context = createMockContext({
      id: 'user-1',
      email: 'user@test.com',
      tenantId: 'tenant-1',
    });

    mockEntityManager.findOne.mockResolvedValue({
      id: 'queue-123',
      name: 'my-queue',
      paused: false,
    });

    const result$ = await interceptor.intercept(context, mockCallHandler);
    const res = await result$.toPromise();

    expect(res).toEqual({ success: true, queueId: 'queue-123' });
    expect(mockEntityManager.findOne).toHaveBeenCalledWith('Queue', {
      where: { id: 'queue-123' },
    });
    expect(auditService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        actorId: 'user-1',
        actorEmail: 'user@test.com',
        action: 'CREATE_QUEUE',
        resourceType: 'QUEUE',
        resourceId: 'queue-123',
        beforeState: null,
        afterState: expect.objectContaining({
          id: 'queue-123',
          name: 'my-queue',
        }),
      }),
    );
  });

  it('should capture audit log with beforeState on mutative action', async () => {
    jest
      .spyOn(reflector, 'get')
      .mockReturnValue({ action: 'UPDATE_QUEUE', resourceType: 'QUEUE' });
    const context = createMockContext(
      { id: 'user-1', email: 'user@test.com', tenantId: 'tenant-1' },
      { id: 'queue-123' },
    );

    // First search finds beforeState, second finds afterState
    mockEntityManager.findOne
      .mockResolvedValueOnce({
        id: 'queue-123',
        name: 'my-queue',
        paused: false,
      }) // before
      .mockResolvedValueOnce({
        id: 'queue-123',
        name: 'my-queue',
        paused: true,
      }); // after

    const result$ = await interceptor.intercept(context, mockCallHandler);
    await result$.toPromise();

    expect(mockEntityManager.findOne).toHaveBeenNthCalledWith(1, 'Queue', {
      where: { id: 'queue-123', tenantId: 'tenant-1' },
    });
    expect(mockEntityManager.findOne).toHaveBeenNthCalledWith(2, 'Queue', {
      where: { id: 'queue-123' },
    });
    expect(auditService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        action: 'UPDATE_QUEUE',
        resourceType: 'QUEUE',
        resourceId: 'queue-123',
        beforeState: expect.objectContaining({ paused: false }),
        afterState: expect.objectContaining({ paused: true }),
      }),
    );
  });
});
