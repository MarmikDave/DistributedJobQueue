jest.mock('uuid', () => ({ v4: () => 'mocked-uuid' }));
import { Test, TestingModule } from '@nestjs/testing';
import { RegisterWorkerCommandHandler } from './register-worker.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Worker,
  WorkerStatus,
} from '../../../infrastructure/database/entities/worker.entity';
import { Tenant } from '../../../infrastructure/database/entities/tenant.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
import { RegisterWorkerCommand } from '../commands/register-worker.command';
import { JwtService } from '@nestjs/jwt';

describe('RegisterWorkerCommandHandler', () => {
  let handler: RegisterWorkerCommandHandler;
  let workerRepo: any;
  let tenantRepo: any;
  let redisService: any;

  const mockRedisClient = {
    hset: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(1),
  };

  beforeEach(async () => {
    workerRepo = {
      count: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn(),
    };
    tenantRepo = {
      findOne: jest.fn(),
    };
    redisService = {
      getClient: jest.fn().mockReturnValue(mockRedisClient),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RegisterWorkerCommandHandler,
        {
          provide: getRepositoryToken(Worker),
          useValue: workerRepo,
        },
        {
          provide: getRepositoryToken(Tenant),
          useValue: tenantRepo,
        },
        {
          provide: RedisService,
          useValue: redisService,
        },
        {
          provide: JwtService,
          useValue: {
            sign: jest.fn().mockReturnValue('mock-jwt-token'),
          },
        },
      ],
    }).compile();

    handler = module.get<RegisterWorkerCommandHandler>(
      RegisterWorkerCommandHandler,
    );
    jest.clearAllMocks();
  });

  it('should successfully register a worker', async () => {
    const tenant = { id: 'tenant-1', isActive: true, maxWorkers: 5 };
    tenantRepo.findOne.mockResolvedValue(tenant);
    workerRepo.count.mockResolvedValue(2);
    workerRepo.findOne.mockResolvedValue(null);
    workerRepo.save.mockImplementation((w) => Promise.resolve(w));

    const command = new RegisterWorkerCommand(
      'tenant-1',
      'worker-123',
      'host-1',
      ['email'],
      5,
      '1.0.0',
    );

    const result = await handler.execute(command);
    expect(result).toBeDefined();
    expect(result.id).toBe('worker-123');
    expect(workerRepo.save).toHaveBeenCalled();
    expect(mockRedisClient.hset).toHaveBeenCalled();
    expect(mockRedisClient.expire).toHaveBeenCalled();
  });

  it('should throw NotFoundException if tenant is not found', async () => {
    tenantRepo.findOne.mockResolvedValue(null);
    const command = new RegisterWorkerCommand(
      'tenant-1',
      'worker-123',
      'host-1',
      ['email'],
      5,
      '1.0.0',
    );

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
  });

  it('should throw ForbiddenException if tenant is inactive', async () => {
    const tenant = { id: 'tenant-1', isActive: false, maxWorkers: 5 };
    tenantRepo.findOne.mockResolvedValue(tenant);
    const command = new RegisterWorkerCommand(
      'tenant-1',
      'worker-123',
      'host-1',
      ['email'],
      5,
      '1.0.0',
    );

    await expect(handler.execute(command)).rejects.toThrow(ForbiddenException);
  });

  it('should throw ForbiddenException if worker registration quota is exceeded', async () => {
    const tenant = { id: 'tenant-1', isActive: true, maxWorkers: 3 };
    tenantRepo.findOne.mockResolvedValue(tenant);
    workerRepo.count.mockResolvedValue(3);
    const command = new RegisterWorkerCommand(
      'tenant-1',
      'worker-123',
      'host-1',
      ['email'],
      5,
      '1.0.0',
    );

    await expect(handler.execute(command)).rejects.toThrow(ForbiddenException);
  });
});
