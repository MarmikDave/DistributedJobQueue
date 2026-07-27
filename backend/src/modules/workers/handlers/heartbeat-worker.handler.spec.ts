import { Test, TestingModule } from '@nestjs/testing';
import { HeartbeatWorkerCommandHandler } from './heartbeat-worker.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Worker } from '../../../infrastructure/database/entities/worker.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException } from '@nestjs/common';
import { HeartbeatWorkerCommand } from '../commands/heartbeat-worker.command';
import { EventBus } from '@nestjs/cqrs';

describe('HeartbeatWorkerCommandHandler', () => {
  let handler: HeartbeatWorkerCommandHandler;
  let workerRepo: any;
  let redisService: any;
  let eventBus: any;

  const mockRedisClient = {
    exists: jest.fn(),
    hset: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(1),
    hget: jest.fn(),
  };

  beforeEach(async () => {
    workerRepo = {
      findOne: jest.fn(),
      update: jest.fn().mockReturnValue(Promise.resolve({ affected: 1 })),
    };
    redisService = {
      getClient: jest.fn().mockReturnValue(mockRedisClient),
    };
    eventBus = {
      publish: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HeartbeatWorkerCommandHandler,
        {
          provide: getRepositoryToken(Worker),
          useValue: workerRepo,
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

    handler = module.get<HeartbeatWorkerCommandHandler>(
      HeartbeatWorkerCommandHandler,
    );
    jest.clearAllMocks();
  });

  it('should update heartbeat when worker already exists in Redis', async () => {
    mockRedisClient.exists.mockResolvedValue(1);
    mockRedisClient.hget.mockResolvedValue(JSON.stringify(['email']));

    const command = new HeartbeatWorkerCommand('tenant-1', 'worker-123', 2);

    await expect(handler.execute(command)).resolves.not.toThrow();

    expect(mockRedisClient.exists).toHaveBeenCalled();
    expect(mockRedisClient.hget).toHaveBeenCalledWith(
      'worker:{tenant-1}:worker-123',
      'queue_names',
    );
    expect(mockRedisClient.hset).toHaveBeenCalled();
    expect(mockRedisClient.expire).toHaveBeenCalled();
    expect(workerRepo.findOne).not.toHaveBeenCalled();
    expect(workerRepo.update).toHaveBeenCalledWith(
      { id: 'worker-123', tenantId: 'tenant-1' },
      { lastHeartbeat: expect.any(Date) },
    );
    expect(eventBus.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        workerId: 'worker-123',
        queueNames: ['email'],
        activeJobs: 2,
      }),
    );
  });

  it('should fall back to database to re-initialize Redis hash if evicted', async () => {
    mockRedisClient.exists.mockResolvedValue(0);
    const dbWorker = {
      hostname: 'host-1',
      queueNames: ['email'],
      status: 'ACTIVE',
    };
    workerRepo.findOne.mockResolvedValue(dbWorker);

    const command = new HeartbeatWorkerCommand('tenant-1', 'worker-123', 0);

    await expect(handler.execute(command)).resolves.not.toThrow();

    expect(mockRedisClient.exists).toHaveBeenCalled();
    expect(workerRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'worker-123', tenantId: 'tenant-1' },
    });
    expect(mockRedisClient.hset).toHaveBeenCalledTimes(2);
    expect(mockRedisClient.expire).toHaveBeenCalled();
    expect(workerRepo.update).toHaveBeenCalled();
    expect(eventBus.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        workerId: 'worker-123',
        queueNames: ['email'],
        activeJobs: 0,
      }),
    );
  });

  it('should throw NotFoundException if worker evicted from Redis is also not found in MySQL', async () => {
    mockRedisClient.exists.mockResolvedValue(0);
    workerRepo.findOne.mockResolvedValue(null);

    const command = new HeartbeatWorkerCommand('tenant-1', 'worker-123', 0);

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
  });
});
