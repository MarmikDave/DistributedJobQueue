import { Test, TestingModule } from '@nestjs/testing';
import { ResumeWorkerHandler } from './resume-worker.handler';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  Worker,
  WorkerStatus,
} from '../../../infrastructure/database/entities/worker.entity';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { NotFoundException } from '@nestjs/common';
import { ResumeWorkerCommand } from '../commands/resume-worker.command';

describe('ResumeWorkerHandler', () => {
  let handler: ResumeWorkerHandler;
  let workerRepo: any;
  let redisService: any;

  const mockRedisClient = {
    exists: jest.fn(),
    hset: jest.fn(),
  };

  beforeEach(async () => {
    workerRepo = {
      findOne: jest.fn(),
      update: jest.fn(),
    };
    redisService = {
      getClient: jest.fn().mockReturnValue(mockRedisClient),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ResumeWorkerHandler,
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

    handler = module.get<ResumeWorkerHandler>(ResumeWorkerHandler);
    jest.clearAllMocks();
  });

  it('should successfully resume worker (ACTIVE status in DB and Redis)', async () => {
    const worker = {
      id: 'worker-123',
      tenantId: 'tenant-1',
      status: WorkerStatus.PAUSED,
    };
    workerRepo.findOne.mockResolvedValue(worker);
    mockRedisClient.exists.mockResolvedValue(1);

    const command = new ResumeWorkerCommand('tenant-1', 'worker-123');

    await expect(handler.execute(command)).resolves.not.toThrow();

    expect(workerRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'worker-123', tenantId: 'tenant-1' },
    });
    expect(workerRepo.update).toHaveBeenCalledWith(
      { id: 'worker-123', tenantId: 'tenant-1' },
      { status: WorkerStatus.ACTIVE },
    );
    expect(mockRedisClient.exists).toHaveBeenCalledWith(
      'worker:{tenant-1}:worker-123',
    );
    expect(mockRedisClient.hset).toHaveBeenCalledWith(
      'worker:{tenant-1}:worker-123',
      { status: WorkerStatus.ACTIVE },
    );
  });

  it('should throw NotFoundException if worker does not exist', async () => {
    workerRepo.findOne.mockResolvedValue(null);

    const command = new ResumeWorkerCommand('tenant-1', 'worker-123');

    await expect(handler.execute(command)).rejects.toThrow(NotFoundException);
  });
});
