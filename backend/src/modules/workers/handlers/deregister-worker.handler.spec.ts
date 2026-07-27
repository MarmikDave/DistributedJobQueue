import { Test, TestingModule } from '@nestjs/testing';
import { DeregisterWorkerCommandHandler } from './deregister-worker.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Worker,
  WorkerStatus,
} from '../../../infrastructure/database/entities/worker.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException } from '@nestjs/common';
import { DeregisterWorkerCommand } from '../commands/deregister-worker.command';

describe('DeregisterWorkerCommandHandler', () => {
  let handler: DeregisterWorkerCommandHandler;
  let workerRepo: any;
  let redisService: any;

  const mockRedisClient = {
    del: jest.fn().mockResolvedValue(1),
  };

  beforeEach(async () => {
    workerRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((w) => Promise.resolve(w)),
    };
    redisService = {
      getClient: jest.fn().mockReturnValue(mockRedisClient),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeregisterWorkerCommandHandler,
        {
          provide: getRepositoryToken(Worker),
          useValue: workerRepo,
        },
        {
          provide: RedisService,
          useValue: redisService,
        },
      ],
    }).compile();

    handler = module.get<DeregisterWorkerCommandHandler>(
      DeregisterWorkerCommandHandler,
    );
    jest.clearAllMocks();
  });

  it('should successfully deregister worker (offline and delete hash)', async () => {
    const worker = {
      id: 'worker-123',
      tenantId: 'tenant-1',
      status: WorkerStatus.ACTIVE,
      lastHeartbeat: new Date(),
    };
    workerRepo.findOne.mockResolvedValue(worker);

    const command = new DeregisterWorkerCommand('tenant-1', 'worker-123');

    await expect(handler.execute(command)).resolves.not.toThrow();

    expect(workerRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'worker-123', tenantId: 'tenant-1' },
    });
    expect(worker.status).toBe(WorkerStatus.OFFLINE);
    expect(workerRepo.save).toHaveBeenCalledWith(worker);
    expect(mockRedisClient.del).toHaveBeenCalledWith(
      'worker:{tenant-1}:worker-123',
    );
  });

  it('should throw NotFoundException if worker does not exist', async () => {
    workerRepo.findOne.mockResolvedValue(null);

    const command = new DeregisterWorkerCommand('tenant-1', 'worker-123');

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
  });
});
