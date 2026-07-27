import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { AppModule } from './../src/app.module';
import { SchedulerModule } from './../src/scheduler/scheduler.module';
import { LeaderElectionService } from './../src/scheduler/leader-election.service';
import { DelayedJobScheduler } from './../src/scheduler/delayed-job.scheduler';
import { WorkerHealthScheduler } from './../src/scheduler/worker-health.scheduler';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from './../src/infrastructure/database/entities/tenant.entity';
import { Queue } from './../src/infrastructure/database/entities/queue.entity';
import {
  Job,
  JobStatus,
} from './../src/infrastructure/database/entities/job.entity';
import {
  Worker,
  WorkerStatus,
} from './../src/infrastructure/database/entities/worker.entity';
import { DeadLetterJob } from './../src/infrastructure/database/entities/dead-letter-job.entity';
import { JobAttempt } from './../src/infrastructure/database/entities/job-attempt.entity';
import { RedisService } from './../src/infrastructure/redis/redis.service';
import { v4 as uuidv4 } from 'uuid';

describe('Scheduler Service (Integration / E2E)', () => {
  jest.setTimeout(30000);
  let app: INestApplication;
  let tenantRepo: Repository<Tenant>;
  let queueRepo: Repository<Queue>;
  let jobRepo: Repository<Job>;
  let workerRepo: Repository<Worker>;
  let dlqRepo: Repository<DeadLetterJob>;
  let attemptRepo: Repository<JobAttempt>;
  let redisService: RedisService;

  const tenantId = `tenant-sched-${uuidv4().substring(0, 8)}`;
  const queueName = 'sched-test-queue';
  let queueId: string;

  beforeAll(async () => {
    // We bootstrap using AppModule + SchedulerModule to have access to full services and repositories
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, SchedulerModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    // Clear background intervals to prevent race conditions during tests
    const schedulerRegistry = app.get(SchedulerRegistry);
    for (const interval of schedulerRegistry.getIntervals()) {
      schedulerRegistry.deleteInterval(interval);
    }

    tenantRepo = app.get(getRepositoryToken(Tenant));
    queueRepo = app.get(getRepositoryToken(Queue));
    jobRepo = app.get(getRepositoryToken(Job));
    workerRepo = app.get(getRepositoryToken(Worker));
    dlqRepo = app.get(getRepositoryToken(DeadLetterJob));
    attemptRepo = app.get(getRepositoryToken(JobAttempt));
    redisService = app.get(RedisService);

    // Seed tenant and queue
    const tenant = new Tenant();
    tenant.id = tenantId;
    tenant.name = `Scheduler Test Tenant ${tenantId}`;
    tenant.slug = tenantId;
    tenant.isActive = true;
    await tenantRepo.save(tenant);

    const queue = new Queue();
    queue.id = uuidv4();
    queue.tenantId = tenantId;
    queue.name = queueName;
    queue.maxConcurrency = 2;
    queue.maxRetries = 2;
    queue.defaultPriority = 5;
    await queueRepo.save(queue);
    queueId = queue.id;
  });

  afterAll(async () => {
    const redis = redisService.getClient();

    // Clean up Redis keys
    const keysPattern = `*${tenantId}*`;
    const keys = await redis.keys(keysPattern);
    if (keys.length > 0) {
      await redis.del(...keys);
    }
    await redis.del('scheduler-lock');

    // Clean up DB
    await dlqRepo.delete({ tenantId });
    await attemptRepo.delete({ tenantId });
    await jobRepo.delete({ tenantId });
    await queueRepo.delete({ tenantId });
    await workerRepo.delete({ tenantId });
    await jobRepo.manager.delete('AuditLog', { tenantId });
    await tenantRepo.delete({ id: tenantId });

    await app.close();
  });

  describe('Leader Election', () => {
    it('should elect only one active leader among multiple instances', async () => {
      const redis = redisService.getClient();
      await redis.del('scheduler-lock');

      // Create a secondary context for testing dual-instances
      const moduleFixture2: TestingModule = await Test.createTestingModule({
        imports: [AppModule, SchedulerModule],
      }).compile();
      const app2 = moduleFixture2.createNestApplication();
      await app2.init();

      const leader1 = app.get(LeaderElectionService);
      const leader2 = app2.get(LeaderElectionService);

      // Force unique instance IDs for the test
      (leader1 as any).instanceId = 'leader-1';
      (leader2 as any).instanceId = 'leader-2';

      // Start both
      await leader1.start();
      await leader2.start();

      // Check that exactly one is leader
      const l1Leader = leader1.amLeader;
      const l2Leader = leader2.amLeader;

      expect(l1Leader !== l2Leader).toBe(true);

      // Stop the current leader and let the other try to acquire
      if (l1Leader) {
        await leader1.stop();
        await (leader2 as any).tryAcquire();
        expect(leader2.amLeader).toBe(true);
      } else {
        await leader2.stop();
        await (leader1 as any).tryAcquire();
        expect(leader1.amLeader).toBe(true);
      }

      // Cleanup
      await leader1.stop();
      await leader2.stop();
      // Suppress expected connection-closing errors from the second app tearing down
      await app2.close().catch(() => {});
    });
  });

  describe('Delayed Job Promotion', () => {
    it('should promote delayed jobs into priority tier stream when execute_at is in the past', async () => {
      const redis = redisService.getClient();
      const delayedKey = `delayed:{${tenantId}:${queueName}}`;
      await redis.del(delayedKey);

      const jobId = uuidv4();
      const executeAt = new Date(Date.now() - 5000); // 5 seconds ago

      // 1. Write job to MySQL with DELAYED status
      const job = new Job();
      job.id = jobId;
      job.tenantId = tenantId;
      job.queueId = queueId;
      job.status = JobStatus.DELAYED;
      job.priority = 5;
      job.payload = { test: 'delayed' };
      job.executeAt = executeAt;
      job.maxAttempts = 3;
      job.attemptCount = 0;
      await jobRepo.save(job);

      // 2. Add to Redis delayed sorted set
      const member = `${jobId}:${queueId}:5:0:3`;
      await redis.zadd(delayedKey, executeAt.getTime().toString(), member);

      // 3. Force lead to run promotion task
      const leader = app.get(LeaderElectionService);
      (leader as any).isLeader = true; // force leadership flag

      const delayedScheduler = app.get(DelayedJobScheduler);
      await delayedScheduler.promoteDelayedJobs();

      // 4. Verify job enqueued to correct normal priority tier stream
      const messages = await redis.xrange(
        `queue:{${tenantId}:${queueName}}:normal`,
        '-',
        '+',
      );
      expect(messages.length).toBe(1);
      expect(messages[0][1]).toContain(jobId);

      // 5. Verify MySQL status updated to QUEUED
      const updatedJob = await jobRepo.findOne({ where: { id: jobId } });
      expect(updatedJob.status).toBe(JobStatus.QUEUED);
      expect(updatedJob.executeAt).toBeNull();
    });
  });

  describe('Stale Worker Recovery', () => {
    beforeEach(async () => {
      // Ensure stream and worker keys are clean before each test in this describe block
      const redis = redisService.getClient();
      const streamKey = `queue:{${tenantId}:${queueName}}:normal`;
      await redis.del(streamKey);
      await redis.del(`worker:{${tenantId}}:worker-dead`);
    });

    it('should recover jobs processing on workers that missed heartbeats', async () => {
      const redis = redisService.getClient();
      const streamKey = `queue:{${tenantId}:${queueName}}:normal`;

      const jobId = uuidv4();

      // 1. Create a job processing on a worker
      const job = new Job();
      job.id = jobId;
      job.tenantId = tenantId;
      job.queueId = queueId;
      job.status = JobStatus.PROCESSING;
      job.priority = 5;
      job.payload = { task: 'reclaim-me' };
      job.workerId = 'worker-dead';
      job.attemptCount = 2;
      job.maxAttempts = 3;
      job.startedAt = new Date();
      await jobRepo.save(job);

      // 2. Register worker in MySQL
      const dbWorker = new Worker();
      dbWorker.id = 'worker-dead';
      dbWorker.tenantId = tenantId;
      dbWorker.hostname = 'dead-host';
      dbWorker.queueNames = [queueName];
      dbWorker.maxConcurrency = 2;
      dbWorker.status = WorkerStatus.ACTIVE;
      dbWorker.lastHeartbeat = new Date(Date.now() - 20000);
      await workerRepo.save(dbWorker);

      // 3. Write stale worker data in Redis
      await redis.hset(`worker:{${tenantId}}:worker-dead`, {
        hostname: 'dead-host',
        queue_names: JSON.stringify([queueName]),
        status: 'ACTIVE',
        last_heartbeat: (Date.now() - 20000).toString(),
        active_jobs: '1',
      });

      // 4. Put job into PEL of stream key (we can do this by XADDing it and XREADGROUP claiming it)
      const streamMsgId = await redis.xadd(
        streamKey,
        '*',
        'job_id',
        jobId,
        'attempt',
        '1',
        'max_attempts',
        '3',
      );

      // Create consumers group if not exists starting from 0
      await redis
        .xgroup('CREATE', streamKey, 'workers', '0', 'MKSTREAM')
        .catch(() => {});

      // Read the message as worker-dead using XREADGROUP to put it into the PEL
      await redis.xreadgroup(
        'GROUP',
        'workers',
        'worker-dead',
        'COUNT',
        '1',
        'STREAMS',
        streamKey,
        '>',
      );

      // 5. Force run health check scheduler
      const leader = app.get(LeaderElectionService);
      (leader as any).isLeader = true; // force leadership flag
      process.env.WORKER_RECOVERY_IDLE_MS = '0';

      const healthScheduler = app.get(WorkerHealthScheduler);
      await healthScheduler.checkWorkerHealth();

      // 6. Verify worker marked STALE in MySQL
      const updatedWorker = await workerRepo.findOne({
        where: { id: 'worker-dead' },
      });
      expect(updatedWorker.status).toBe(WorkerStatus.STALE);

      // 7. Verify worker hash deleted in Redis
      const redisWorker = await redis.exists(
        `worker:{${tenantId}}:worker-dead`,
      );
      expect(redisWorker).toBe(0);

      // 8. Verify job status reverted to QUEUED and attemptCount incremented to 2
      const updatedJob = await jobRepo.findOne({ where: { id: jobId } });
      expect(updatedJob.status).toBe(JobStatus.QUEUED);
      expect(updatedJob.attemptCount).toBe(2);
      expect(updatedJob.workerId).toBeNull();

      // 9. Verify a new job attempt history record exists
      const attempts = await attemptRepo.find({ where: { jobId } });
      expect(attempts.length).toBe(1);
      expect(attempts[0].attemptNum).toBe(2);
      expect(attempts[0].status).toBe('FAILED');
      expect(attempts[0].errorMessage).toBe('Worker heartbeat timeout');

      // 10. Verify new message enqueued in Redis stream
      const streamMsgs = await redis.xrange(streamKey, '-', '+');
      // Should have 2 messages: the original (recovered) and the new enqueued one
      expect(streamMsgs.length).toBe(2);

      // 11. Verify old message acknowledged from PEL
      const p = await redis.xpending(streamKey, 'workers', '-', '+', 10);
      // Pending list should be empty (since recovery-consumer XACKed it)
      expect(p.length).toBe(0);
    });
  });
});
