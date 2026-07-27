import { Test, TestingModule } from '@nestjs/testing';
import { LeaderElectionService } from './leader-election.service';
import { RedisService } from '../infrastructure/redis/redis.service';

describe('LeaderElectionService', () => {
  let service: LeaderElectionService;
  let redisClientMock: any;
  let redisServiceMock: any;

  beforeEach(async () => {
    redisClientMock = {
      set: jest.fn(),
      get: jest.fn(),
      expire: jest.fn(),
      del: jest.fn(),
    };

    redisServiceMock = {
      getClient: jest.fn().mockReturnValue(redisClientMock),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LeaderElectionService,
        {
          provide: RedisService,
          useValue: redisServiceMock,
        },
      ],
    }).compile();

    service = module.get<LeaderElectionService>(LeaderElectionService);
  });

  afterEach(async () => {
    await service.stop();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should successfully acquire leadership if lock key is set successfully', async () => {
    redisClientMock.set.mockResolvedValue('OK');

    await (service as any).tryAcquire();

    expect(redisClientMock.set).toHaveBeenCalledWith(
      'scheduler-lock',
      service.getInstanceId(),
      'EX',
      30,
      'NX',
    );
    expect(service.amLeader).toBe(true);
  });

  it('should renew leadership if another instance has not taken over', async () => {
    redisClientMock.set.mockResolvedValue(null);
    redisClientMock.get.mockResolvedValue(service.getInstanceId());
    redisClientMock.expire.mockResolvedValue(1);

    await (service as any).tryAcquire();

    expect(redisClientMock.set).toHaveBeenCalled();
    expect(redisClientMock.get).toHaveBeenCalledWith('scheduler-lock');
    expect(redisClientMock.expire).toHaveBeenCalledWith('scheduler-lock', 30);
    expect(service.amLeader).toBe(true);
  });

  it('should lose leadership if another instance holds the lock', async () => {
    // Setup initial leadership
    redisClientMock.set.mockResolvedValue('OK');
    await (service as any).tryAcquire();
    expect(service.amLeader).toBe(true);

    // Try to acquire again, but lock belongs to someone else
    redisClientMock.set.mockResolvedValue(null);
    redisClientMock.get.mockResolvedValue('other-instance-id');

    await (service as any).tryAcquire();

    expect(service.amLeader).toBe(false);
  });

  it('should delete the lock on stop if this instance holds it', async () => {
    // Acquire leadership
    redisClientMock.set.mockResolvedValue('OK');
    await (service as any).tryAcquire();

    // Mock that we still hold it when stopping
    redisClientMock.get.mockResolvedValue(service.getInstanceId());

    await service.stop();

    expect(redisClientMock.del).toHaveBeenCalledWith('scheduler-lock');
    expect(service.amLeader).toBe(false);
  });

  it('should not delete the lock on stop if another instance holds it', async () => {
    // Acquire leadership
    redisClientMock.set.mockResolvedValue('OK');
    await (service as any).tryAcquire();

    // Mock that someone else took it
    redisClientMock.get.mockResolvedValue('other-instance-id');

    await service.stop();

    expect(redisClientMock.del).not.toHaveBeenCalled();
  });
});
