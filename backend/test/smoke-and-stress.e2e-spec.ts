import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { AppModule } from './../src/app.module';
import { CommandBus, EventBus } from '@nestjs/cqrs';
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
import { RateLimitRule } from './../src/infrastructure/database/entities/rate-limit-rule.entity';
import { RedisService } from './../src/infrastructure/redis/redis.service';
import { JobExecutor } from './../src/worker/job-executor';
import { WorkerRunner } from './../src/worker/worker.runner';
import { WorkerModule } from './../src/worker/worker.module';
import { emailQueueHandler } from './../src/worker/handlers/email-queue.handler';
import { CreateQueueCommand } from './../src/modules/queues/commands/create-queue.command';
import { EnqueueJobCommand } from './../src/modules/jobs/commands/enqueue-job.command';
import { MarkJobProcessingCommand } from './../src/modules/jobs/commands/mark-job-processing.command';
import { CompleteJobCommand } from './../src/modules/jobs/commands/complete-job.command';
import { FailJobCommand } from './../src/modules/jobs/commands/fail-job.command';
import { RegisterWorkerCommand } from './../src/modules/workers/commands/register-worker.command';
import { HeartbeatWorkerCommand } from './../src/modules/workers/commands/heartbeat-worker.command';
import { SchedulerRegistry } from '@nestjs/schedule';
import { v4 as uuidv4 } from 'uuid';

describe('Smoke and Stress Tests (Integration / e2e)', () => {
  jest.setTimeout(30000);
  let app: INestApplication;
  let commandBus: CommandBus;
  let eventBus: EventBus;
  let tenantRepo: Repository<Tenant>;
  let queueRepo: Repository<Queue>;
  let jobRepo: Repository<Job>;
  let workerRepo: Repository<Worker>;
  let dlqRepo: Repository<DeadLetterJob>;
  let rateLimitRuleRepo: Repository<RateLimitRule>;
  let redisService: RedisService;

  const tenantId = `tenant-smoke-${uuidv4().substring(0, 8)}`;
  let queueId: string;
  const queueName = 'test-e2e-queue';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, WorkerModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    // Clear background intervals to prevent race conditions during tests
    const schedulerRegistry = app.get(SchedulerRegistry);
    for (const interval of schedulerRegistry.getIntervals()) {
      schedulerRegistry.deleteInterval(interval);
    }

    commandBus = app.get(CommandBus);
    eventBus = app.get(EventBus);
    tenantRepo = app.get(getRepositoryToken(Tenant));
    queueRepo = app.get(getRepositoryToken(Queue));
    jobRepo = app.get(getRepositoryToken(Job));
    workerRepo = app.get(getRepositoryToken(Worker));
    dlqRepo = app.get(getRepositoryToken(DeadLetterJob));
    rateLimitRuleRepo = app.get(getRepositoryToken(RateLimitRule));
    redisService = app.get(RedisService);
  });

  afterAll(async () => {
    const redis = redisService.getClient();
    const keysPattern = `*${tenantId}*`;
    const keys = await redis.keys(keysPattern);
    if (keys.length > 0) {
      await redis.del(...keys);
    }

    await redis.del(`worker:{${tenantId}}:worker-1`);
    await redis.del(`delayed:{${tenantId}:${queueName}}`);
    await redis.del(`queue:{${tenantId}:${queueName}}:high`);
    await redis.del(`queue:{${tenantId}:${queueName}}:normal`);
    await redis.del(`queue:{${tenantId}:${queueName}}:low`);
    await redis.del(`dlq:{${tenantId}:${queueName}}`);

    await dlqRepo.delete({ tenantId });
    await jobRepo.manager.delete(JobAttempt, { tenantId });
    await jobRepo.delete({ tenantId });
    await queueRepo.delete({ tenantId });
    await workerRepo.delete({ tenantId });
    await jobRepo.manager.delete('AuditLog', { tenantId });
    await tenantRepo.delete({ id: tenantId });

    await app.close();
  });

  describe('SMOKE TEST: End-to-End CQRS Flow', () => {
    it('1. Should setup active Tenant in database', async () => {
      const tenant = new Tenant();
      tenant.id = tenantId;
      tenant.name = `Smoke Test Tenant ${tenantId}`;
      tenant.slug = tenantId;
      tenant.isActive = true;
      tenant.maxQueues = 10;
      tenant.maxWorkers = 5;
      await tenantRepo.save(tenant);

      const dbTenant = await tenantRepo.findOne({ where: { id: tenantId } });
      expect(dbTenant).toBeDefined();
      expect(dbTenant.isActive).toBe(true);
    });

    it('2. Should create a queue', async () => {
      const command = new CreateQueueCommand(
        tenantId,
        queueName,
        2,
        5,
        3,
        'exponential',
        1000,
        10000,
        1000,
        100,
      );

      const result = await commandBus.execute(command);
      expect(result.queueId).toBeDefined();
      queueId = result.queueId;

      const dbQueue = await queueRepo.findOne({ where: { id: queueId } });
      expect(dbQueue).toBeDefined();
      expect(dbQueue.name).toBe(queueName);

      const redis = redisService.getClient();
      const info = await redis
        .xinfo('GROUPS', `queue:{${tenantId}:${queueName}}:normal`)
        .catch(() => []);
      expect(info.length).toBeGreaterThan(0);
    });

    it('3. Should register a worker and send heartbeats', async () => {
      const workerId = 'worker-1';
      const registerCmd = new RegisterWorkerCommand(
        tenantId,
        workerId,
        'smoke-hostname',
        [queueName],
        2,
        '1.0.0',
      );

      const worker = await commandBus.execute(registerCmd);
      expect(worker.id).toBe(workerId);
      expect(worker.status).toBe(WorkerStatus.ACTIVE);

      const dbWorker = await workerRepo.findOne({
        where: { id: workerId, tenantId },
      });
      expect(dbWorker).toBeDefined();

      const redis = redisService.getClient();
      const redisWorker = await redis.hgetall(
        `worker:{${tenantId}}:${workerId}`,
      );
      expect(redisWorker.status).toBe('ACTIVE');

      const heartbeatCmd = new HeartbeatWorkerCommand(tenantId, workerId, 1);
      await expect(commandBus.execute(heartbeatCmd)).resolves.not.toThrow();

      const updatedRedisWorker = await redis.hgetall(
        `worker:{${tenantId}}:${workerId}`,
      );
      expect(updatedRedisWorker.active_jobs).toBe('1');
    });

    it('4. Should enqueue, process, and complete a job successfully', async () => {
      const idempKey = `idemp-${uuidv4()}`;
      const enqueueCmd = new EnqueueJobCommand(
        tenantId,
        queueId,
        { action: 'send_email', to: 'test@example.com' },
        5,
        0,
        undefined,
        3600,
        idempKey,
      );

      const { jobId } = await commandBus.execute(enqueueCmd);
      expect(jobId).toBeDefined();

      const dbJob = await jobRepo.findOne({ where: { id: jobId } });
      expect(dbJob).toBeDefined();
      expect(dbJob.status).toBe(JobStatus.QUEUED);

      const redis = redisService.getClient();
      const messages = await redis.xrange(
        `queue:{${tenantId}:${queueName}}:normal`,
        '-',
        '+',
      );
      expect(messages.length).toBe(1);
      const streamMessageId = messages[0][0];

      const markProcessingCmd = new MarkJobProcessingCommand(
        tenantId,
        jobId,
        'worker-1',
        1,
      );
      await expect(
        commandBus.execute(markProcessingCmd),
      ).resolves.not.toThrow();

      const dbJobProcessing = await jobRepo.findOne({ where: { id: jobId } });
      expect(dbJobProcessing.status).toBe(JobStatus.PROCESSING);
      expect(dbJobProcessing.workerId).toBe('worker-1');

      const completeCmd = new CompleteJobCommand(
        tenantId,
        jobId,
        'worker-1',
        streamMessageId,
        'normal',
        queueName,
        { success: true, timestamp: Date.now() },
        250,
      );
      await expect(commandBus.execute(completeCmd)).resolves.not.toThrow();

      const dbJobCompleted = await jobRepo.findOne({ where: { id: jobId } });
      expect(dbJobCompleted.status).toBe(JobStatus.COMPLETED);

      const streamPending = await redis.xpending(
        `queue:{${tenantId}:${queueName}}:normal`,
        'workers',
      );
      expect(streamPending[0]).toBe(0);
    });

    it('5. Should retry a failed job and routing to DLQ when max attempts exceeded', async () => {
      const enqueueCmd = new EnqueueJobCommand(
        tenantId,
        queueId,
        { action: 'flaky_task' },
        5,
        0,
        undefined,
        3600,
        undefined,
        2,
      );

      const { jobId } = await commandBus.execute(enqueueCmd);

      const redis = redisService.getClient();
      const messages = await redis.xrange(
        `queue:{${tenantId}:${queueName}}:normal`,
        '-',
        '+',
      );
      const streamMessageId = messages[messages.length - 1][0];

      await commandBus.execute(
        new MarkJobProcessingCommand(tenantId, jobId, 'worker-1', 1),
      );

      const failCmd1 = new FailJobCommand(
        tenantId,
        jobId,
        'worker-1',
        streamMessageId,
        'normal',
        queueName,
        new Error('First attempt failed'),
        100,
      );
      await commandBus.execute(failCmd1);

      const dbJobRetry = await jobRepo.findOne({ where: { id: jobId } });
      expect(dbJobRetry.status).toBe(JobStatus.RETRY_SCHEDULED);
      expect(dbJobRetry.attemptCount).toBe(1);

      const members = await redis.zrange(
        `delayed:{${tenantId}:${queueName}}`,
        0,
        -1,
      );
      const member = members.find((m) => m.startsWith(jobId));
      expect(member).toBeDefined();

      if (member) {
        await redis.zrem(`delayed:{${tenantId}:${queueName}}`, member);
      }
      const reEnqueueMessageId = await redis.xadd(
        `queue:{${tenantId}:${queueName}}:normal`,
        '*',
        'job_id',
        jobId,
        'queue_id',
        queueId,
        'priority',
        '5',
        'attempt',
        '1',
        'max_attempts',
        '2',
      );

      await commandBus.execute(
        new MarkJobProcessingCommand(tenantId, jobId, 'worker-1', 2),
      );

      const failCmd2 = new FailJobCommand(
        tenantId,
        jobId,
        'worker-1',
        reEnqueueMessageId,
        'normal',
        queueName,
        new Error('Second attempt failed, final'),
        150,
      );
      await commandBus.execute(failCmd2);

      const dbJobDlq = await jobRepo.findOne({ where: { id: jobId } });
      expect(dbJobDlq.status).toBe(JobStatus.DEAD_LETTER);
      expect(dbJobDlq.attemptCount).toBe(2);

      const dlqEntry = await dlqRepo.findOne({ where: { jobId } });
      expect(dlqEntry).toBeDefined();
      expect(dlqEntry.lastError).toBe('Second attempt failed, final');

      const dlqStream = await redis.xrange(
        `dlq:{${tenantId}:${queueName}}`,
        '-',
        '+',
      );
      expect(dlqStream.length).toBe(1);
    });

    it('6. Should boot WorkerRunner and automatically process an enqueued job', async () => {
      const workerRunner = app.get(WorkerRunner);
      const jobExecutor = app.get(JobExecutor);

      jobExecutor.register(queueName, emailQueueHandler);

      process.env.TENANT_ID = tenantId;
      process.env.WORKER_QUEUES = queueName;
      process.env.WORKER_MAX_CONCURRENCY = '2';

      const enqueueCmd = new EnqueueJobCommand(
        tenantId,
        queueId,
        { to: 'worker-runner-e2e@example.com', subject: 'Runner E2E check' },
        5,
      );
      const { jobId } = await commandBus.execute(enqueueCmd);

      const runPromise = workerRunner.start('e2e-runner-1');

      await new Promise((resolve) => setTimeout(resolve, 3000));

      await workerRunner.drain();
      await workerRunner.waitForInFlight();
      await runPromise;

      const dbJob = await jobRepo.findOne({ where: { id: jobId } });
      expect(dbJob).toBeDefined();
      expect(dbJob.status).toBe(JobStatus.COMPLETED);
      expect(dbJob.result).toBeDefined();
      expect(dbJob.result.success).toBe(true);
      expect(dbJob.result.to).toBe('worker-runner-e2e@example.com');
    });
  });

  describe('STRESS TEST: High Concurrency Enqueuing & Idempotency', () => {
    it('1. Concurrently enqueue 100 jobs and verify no race conditions / duplicate ID key leaks', async () => {
      // Clean up any leftover jobs from previous tests to ensure a clean count
      await dlqRepo.delete({ tenantId });
      await jobRepo.manager.delete(JobAttempt, { tenantId });
      await jobRepo.delete({ tenantId });

      const concurrencyLimit = 100;
      const promises: Promise<any>[] = [];

      for (let i = 0; i < concurrencyLimit; i++) {
        const idempKey = `stress-idemp-${tenantId}-${i}`;
        promises.push(
          commandBus.execute(
            new EnqueueJobCommand(
              tenantId,
              queueId,
              { index: i },
              5,
              0,
              undefined,
              300,
              idempKey,
            ),
          ),
        );
      }

      const results = await Promise.all(promises);
      expect(results.length).toBe(concurrencyLimit);

      const dbJobsCount = await jobRepo.count({
        where: { tenantId, status: JobStatus.QUEUED },
      });
      expect(dbJobsCount).toBe(concurrencyLimit);

      // Clean up child rows and jobs to reset queue depth for subsequent tests
      await dlqRepo.delete({ tenantId });
      await jobRepo.manager.delete(JobAttempt, { tenantId });
      await jobRepo.delete({ tenantId });
      const redis = redisService.getClient();
      await redis.del(`queue:{${tenantId}:${queueName}}:normal`);
    });

    it('2. Concurrently submit duplicate idempotency keys to verify race-free deduplication', async () => {
      const idempKey = `stress-race-idemp-${uuidv4()}`;
      const enqueueCmd = new EnqueueJobCommand(
        tenantId,
        queueId,
        { data: 'race-test' },
        5,
        0,
        undefined,
        300,
        idempKey,
      );

      const racePromises = Array.from({ length: 10 }).map(() =>
        commandBus.execute(enqueueCmd),
      );
      const results = await Promise.all(racePromises);

      const firstJobId = results[0].jobId;
      expect(firstJobId).toBeDefined();
      for (const res of results) {
        expect(res.jobId).toBe(firstJobId);
      }

      const jobCount = await jobRepo.count({
        where: { tenantId, idempotencyKey: idempKey },
      });
      expect(jobCount).toBe(1);
    });
  });
});
