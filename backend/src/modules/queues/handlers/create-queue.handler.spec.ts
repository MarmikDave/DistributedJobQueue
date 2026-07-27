import { Test, TestingModule } from '@nestjs/testing';
jest.mock('uuid', () => ({ v4: () => 'mocked-uuid' }));
import { CreateQueueCommandHandler } from './create-queue.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Queue } from '../../../infrastructure/database/entities/queue.entity';
import { Tenant } from '../../../infrastructure/database/entities/tenant.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { EventBus } from '@nestjs/cqrs';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { CreateQueueCommand } from '../commands/create-queue.command';

describe('CreateQueueCommandHandler', () => {
  let handler: CreateQueueCommandHandler;
  let queueRepo: any;
  let tenantRepo: any;
  let redisService: any;
  let eventBus: any;

  const mockRedisClient = {
    xgroup: jest.fn().mockResolvedValue('OK'),
  };

  beforeEach(async () => {
    queueRepo = {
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
    eventBus = {
      publish: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CreateQueueCommandHandler,
        {
          provide: getRepositoryToken(Queue),
          useValue: queueRepo,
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
          provide: EventBus,
          useValue: eventBus,
        },
      ],
    }).compile();

    handler = module.get<CreateQueueCommandHandler>(CreateQueueCommandHandler);
    jest.clearAllMocks();
  });

  it('should successfully create a queue', async () => {
    const tenant = { id: 'tenant-1', isActive: true, maxQueues: 5 };
    tenantRepo.findOne.mockResolvedValue(tenant);
    queueRepo.count.mockResolvedValue(2);
    queueRepo.findOne.mockResolvedValue(null);
    queueRepo.save.mockResolvedValue({});

    const command = new CreateQueueCommand(
      'tenant-1',
      'email-queue',
      5,
      5,
      3,
      'exponential',
      1000,
      10000,
      1000,
      10000,
    );

    const result = await handler.execute(command);
    expect(result).toBeDefined();
    expect(result.queueId).toBeDefined();
    expect(tenantRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'tenant-1' },
    });
    expect(queueRepo.count).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1' },
    });
    expect(queueRepo.save).toHaveBeenCalled();
    expect(mockRedisClient.xgroup).toHaveBeenCalledTimes(4);
    expect(eventBus.publish).toHaveBeenCalled();
  });

  it('should throw NotFoundException if tenant does not exist', async () => {
    tenantRepo.findOne.mockResolvedValue(null);
    const command = new CreateQueueCommand(
      'tenant-1',
      'email-queue',
      5,
      5,
      3,
      'exponential',
      1000,
      10000,
    );

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
  });

  it('should throw ForbiddenException if tenant is inactive', async () => {
    const tenant = { id: 'tenant-1', isActive: false, maxQueues: 5 };
    tenantRepo.findOne.mockResolvedValue(tenant);
    const command = new CreateQueueCommand(
      'tenant-1',
      'email-queue',
      5,
      5,
      3,
      'exponential',
      1000,
      10000,
    );

    await expect(handler.execute(command)).rejects.toThrow(ForbiddenException);
  });

  it('should throw ForbiddenException if queue quota is exceeded', async () => {
    const tenant = { id: 'tenant-1', isActive: true, maxQueues: 2 };
    tenantRepo.findOne.mockResolvedValue(tenant);
    queueRepo.count.mockResolvedValue(2);
    const command = new CreateQueueCommand(
      'tenant-1',
      'email-queue',
      5,
      5,
      3,
      'exponential',
      1000,
      10000,
    );

    await expect(handler.execute(command)).rejects.toThrow(ForbiddenException);
  });

  it('should throw ConflictException if queue name already exists for tenant', async () => {
    const tenant = { id: 'tenant-1', isActive: true, maxQueues: 5 };
    tenantRepo.findOne.mockResolvedValue(tenant);
    queueRepo.count.mockResolvedValue(2);
    queueRepo.findOne.mockResolvedValue({ id: 'existing-queue-id' });

    const command = new CreateQueueCommand(
      'tenant-1',
      'email-queue',
      5,
      5,
      3,
      'exponential',
      1000,
      10000,
    );

    await expect(handler.execute(command)).rejects.toThrow(ConflictException);
  });
});
