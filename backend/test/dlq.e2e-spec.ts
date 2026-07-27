import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from './../src/infrastructure/database/entities/tenant.entity';
import { Queue } from './../src/infrastructure/database/entities/queue.entity';
import {
  Job,
  JobStatus,
} from './../src/infrastructure/database/entities/job.entity';
import { DeadLetterJob } from './../src/infrastructure/database/entities/dead-letter-job.entity';
import { User } from './../src/infrastructure/database/entities/user.entity';
import { RedisService } from './../src/infrastructure/redis/redis.service';
import { JwtService } from '@nestjs/jwt';
import { v4 as uuidv4 } from 'uuid';

describe('Dead-Letter Queue (DLQ) Endpoints (E2E)', () => {
  jest.setTimeout(30000);
  let app: INestApplication;
  let tenantRepo: Repository<Tenant>;
  let userRepo: Repository<User>;
  let queueRepo: Repository<Queue>;
  let jobRepo: Repository<Job>;
  let dlqRepo: Repository<DeadLetterJob>;
  let redisService: RedisService;
  let jwtService: JwtService;
  let accessToken: string;
  let userId: string;

  const tenantId = `tenant-dlq-${uuidv4().substring(0, 8)}`;
  const queueName = 'dlq-test-queue';
  let queueId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    tenantRepo = app.get(getRepositoryToken(Tenant));
    userRepo = app.get(getRepositoryToken(User));
    queueRepo = app.get(getRepositoryToken(Queue));
    jobRepo = app.get(getRepositoryToken(Job));
    dlqRepo = app.get(getRepositoryToken(DeadLetterJob));
    redisService = app.get(RedisService);
    jwtService = app.get(JwtService);

    // Seed tenant
    const tenant = new Tenant();
    tenant.id = tenantId;
    tenant.name = `DLQ Test Tenant ${tenantId}`;
    tenant.slug = tenantId;
    tenant.isActive = true;
    await tenantRepo.save(tenant);

    // Seed owner user
    const user = new User();
    user.id = uuidv4();
    user.tenantId = tenantId;
    user.email = `owner-${tenantId}@example.com`;
    user.passwordHash = 'hash';
    user.role = 'OWNER';
    user.isActive = true;
    await userRepo.save(user);
    userId = user.id;

    // Generate JWT access token
    accessToken = jwtService.sign({
      sub: user.id,
      tenantId: tenantId,
      email: user.email,
      role: user.role,
      jti: uuidv4(),
    });

    // Seed queue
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
    await redis.del(`bulk-retry-limit:${tenantId}`);

    // Clean up database
    await dlqRepo.delete({ tenantId });
    await jobRepo.delete({ tenantId });
    await userRepo.delete({ tenantId });
    await queueRepo.delete({ tenantId });
    // audit_logs has ON DELETE RESTRICT — must be deleted before tenant
    await jobRepo.manager.delete('AuditLog', { tenantId });
    await tenantRepo.delete({ id: tenantId });

    await app.close();
  });

  beforeEach(async () => {
    // Clear DLQ and Jobs before each test to ensure isolation
    await dlqRepo.delete({ tenantId });
    await jobRepo.delete({ tenantId });

    // Clear Redis rate limit for tenant
    const redis = redisService.getClient();
    await redis.del(`bulk-retry-limit:${tenantId}`);

    // Clear stream
    const streamKeys = await redis.keys(`*${tenantId}:${queueName}*`);
    if (streamKeys.length > 0) {
      await redis.del(...streamKeys);
    }
  });

  async function seedDeadLetterJob(
    jobId: string,
    payload: any,
    errorMsg: string,
    priority = 5,
    movedAt = new Date(),
  ) {
    const job = new Job();
    job.id = jobId;
    job.tenantId = tenantId;
    job.queueId = queueId;
    job.status = JobStatus.DEAD_LETTER;
    job.priority = priority;
    job.payload = payload;
    job.maxAttempts = 3;
    job.attemptCount = 3;
    await jobRepo.save(job);

    const dlq = new DeadLetterJob();
    dlq.id = uuidv4();
    dlq.tenantId = tenantId;
    dlq.jobId = jobId;
    dlq.queueId = queueId;
    dlq.payload = payload;
    dlq.lastError = errorMsg;
    dlq.totalAttempts = 3;
    dlq.movedAt = movedAt;
    await dlqRepo.save(dlq);

    return { job, dlq };
  }

  describe('GET /api/v1/queues/:id/dlq', () => {
    it('should return paginated dead letter jobs', async () => {
      const jobId1 = uuidv4();
      const jobId2 = uuidv4();
      await seedDeadLetterJob(jobId1, { task: 'task1' }, 'Timeout occurred');
      await seedDeadLetterJob(jobId2, { task: 'task2' }, 'Connection failure');

      const response = await request(app.getHttpServer())
        .get(`/api/v1/queues/${queueId}/dlq`)
        .set('Authorization', 'Bearer ' + accessToken)
        .set('x-tenant-id', tenantId)
        .expect(HttpStatus.OK);

      expect(response.body.items).toHaveLength(2);
      expect(response.body.total).toBe(2);
      expect(response.body.page).toBe(1);
      expect(response.body.limit).toBe(50);
    });

    it('should search DLQ by error keyword', async () => {
      await seedDeadLetterJob(
        uuidv4(),
        { task: 'task1' },
        'Database timeout error',
      );
      await seedDeadLetterJob(
        uuidv4(),
        { task: 'task2' },
        'API connection error',
      );

      const response = await request(app.getHttpServer())
        .get(`/api/v1/queues/${queueId}/dlq`)
        .query({ errorSearch: 'timeout' })
        .set('Authorization', 'Bearer ' + accessToken)
        .set('x-tenant-id', tenantId)
        .expect(HttpStatus.OK);

      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0].lastError).toContain(
        'Database timeout error',
      );
      expect(response.body.total).toBe(1);
    });

    it('should filter by from and to dates', async () => {
      const pastDate = new Date('2026-01-01T12:00:00.000Z');
      const middleDate = new Date('2026-01-02T12:00:00.000Z');
      const futureDate = new Date('2026-01-03T12:00:00.000Z');

      await seedDeadLetterJob(uuidv4(), { task: '1' }, 'error 1', 5, pastDate);
      await seedDeadLetterJob(
        uuidv4(),
        { task: '2' },
        'error 2',
        5,
        middleDate,
      );
      await seedDeadLetterJob(
        uuidv4(),
        { task: '3' },
        'error 3',
        5,
        futureDate,
      );

      const response = await request(app.getHttpServer())
        .get(`/api/v1/queues/${queueId}/dlq`)
        .query({
          from: '2026-01-02T00:00:00.000Z',
          to: '2026-01-02T23:59:59.000Z',
        })
        .set('Authorization', 'Bearer ' + accessToken)
        .set('x-tenant-id', tenantId)
        .expect(HttpStatus.OK);

      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0].payload.task).toBe('2');
      expect(response.body.total).toBe(1);
    });
  });

  describe('POST /api/v1/queues/:id/dlq/:jobId/retry', () => {
    it('should requeue job with original payload if no body supplied', async () => {
      const jobId = uuidv4();
      await seedDeadLetterJob(jobId, { foo: 'bar' }, 'Some error');

      const response = await request(app.getHttpServer())
        .post(`/api/v1/queues/${queueId}/dlq/${jobId}/retry`)
        .set('Authorization', 'Bearer ' + accessToken)
        .set('x-tenant-id', tenantId)
        .set('x-user-id', 'op-test')
        .expect(HttpStatus.OK);

      expect(response.body.jobId).toBe(jobId);

      // Verify parent job is updated
      const updatedJob = await jobRepo.findOne({ where: { id: jobId } });
      expect(updatedJob.status).toBe(JobStatus.QUEUED);
      expect(updatedJob.attemptCount).toBe(0);
      expect(updatedJob.workerId).toBeNull();
      expect(updatedJob.startedAt).toBeNull();
      expect(updatedJob.completedAt).toBeNull();
      expect(updatedJob.result).toBeNull();

      // Verify DLQ metadata
      const updatedDlq = await dlqRepo.findOne({ where: { jobId } });
      expect(updatedDlq.requeuedAt).toBeInstanceOf(Date);
      expect(updatedDlq.requeuedBy).toBe(userId);

      // Verify added back to Redis stream
      const redis = redisService.getClient();
      const messages = await redis.xrange(
        `queue:{${tenantId}:${queueName}}:normal`,
        '-',
        '+',
      );
      expect(messages).toHaveLength(1);
      const fields = messages[0][1];

      // Index of field keys
      const jobIdIdx = fields.indexOf('job_id');
      expect(fields[jobIdIdx + 1]).toBe(jobId);
      const requeuedIdx = fields.indexOf('requeued_from_dlq');
      expect(fields[requeuedIdx + 1]).toBe('1');
    });

    it('should requeue job with modified payload', async () => {
      const jobId = uuidv4();
      await seedDeadLetterJob(jobId, { foo: 'bar' }, 'Some error');

      await request(app.getHttpServer())
        .post(`/api/v1/queues/${queueId}/dlq/${jobId}/retry`)
        .send({ payload: { foo: 'baz-modified' } })
        .set('Authorization', 'Bearer ' + accessToken)
        .set('x-tenant-id', tenantId)
        .set('x-user-id', 'op-test')
        .expect(HttpStatus.OK);

      const updatedJob = await jobRepo.findOne({ where: { id: jobId } });
      expect(updatedJob.payload).toEqual({ foo: 'baz-modified' });
    });
  });

  describe('DELETE /api/v1/queues/:id/dlq/:jobId', () => {
    it('should delete from DLQ but keep parent job in DEAD_LETTER state', async () => {
      const jobId = uuidv4();
      await seedDeadLetterJob(jobId, { data: 123 }, 'Fatal');

      await request(app.getHttpServer())
        .delete(`/api/v1/queues/${queueId}/dlq/${jobId}`)
        .set('Authorization', 'Bearer ' + accessToken)
        .set('x-tenant-id', tenantId)
        .expect(HttpStatus.OK);

      // DLQ record should be gone
      const dlqRecord = await dlqRepo.findOne({ where: { jobId } });
      expect(dlqRecord).toBeNull();

      // Parent Job record should still exist in DEAD_LETTER
      const jobRecord = await jobRepo.findOne({ where: { id: jobId } });
      expect(jobRecord).not.toBeNull();
      expect(jobRecord.status).toBe(JobStatus.DEAD_LETTER);
    });
  });

  describe('POST /api/v1/queues/:id/dlq/bulk-retry', () => {
    it('should reject bulk retries with > 1000 jobs', async () => {
      const tooManyJobIds = Array.from({ length: 1001 }, () => uuidv4());

      await request(app.getHttpServer())
        .post(`/api/v1/queues/${queueId}/dlq/bulk-retry`)
        .send({ jobIds: tooManyJobIds })
        .set('Authorization', 'Bearer ' + accessToken)
        .set('x-tenant-id', tenantId)
        .expect(HttpStatus.BAD_REQUEST);
    });

    it('should bulk retry up to 100 jobs', async () => {
      const jobIds = [uuidv4(), uuidv4(), uuidv4()];
      for (const id of jobIds) {
        await seedDeadLetterJob(id, { task: id }, 'error');
      }

      const response = await request(app.getHttpServer())
        .post(`/api/v1/queues/${queueId}/dlq/bulk-retry`)
        .send({ jobIds })
        .set('Authorization', 'Bearer ' + accessToken)
        .set('x-tenant-id', tenantId)
        .set('x-user-id', 'op-bulk')
        .expect(HttpStatus.OK);

      expect(response.body.requeuedCount).toBe(3);

      for (const id of jobIds) {
        const job = await jobRepo.findOne({ where: { id } });
        expect(job.status).toBe(JobStatus.QUEUED);
        const dlq = await dlqRepo.findOne({ where: { jobId: id } });
        expect(dlq.requeuedBy).toBe(userId);
      }
    });

    it('should enforce rate limit of 10 bulk retries per minute', async () => {
      const jobIds = Array.from({ length: 11 }, () => uuidv4());
      for (const id of jobIds) {
        await seedDeadLetterJob(id, { x: 1 }, 'err');
      }

      // First 10 requests should succeed
      for (let i = 0; i < 10; i++) {
        await request(app.getHttpServer())
          .post(`/api/v1/queues/${queueId}/dlq/bulk-retry`)
          .send({ jobIds: [jobIds[i]] })
          .set('Authorization', 'Bearer ' + accessToken)
          .set('x-tenant-id', tenantId)
          .expect(HttpStatus.OK);
      }

      // 11th request should return 429
      const response = await request(app.getHttpServer())
        .post(`/api/v1/queues/${queueId}/dlq/bulk-retry`)
        .send({ jobIds: [jobIds[10]] })
        .set('Authorization', 'Bearer ' + accessToken)
        .set('x-tenant-id', tenantId)
        .expect(HttpStatus.TOO_MANY_REQUESTS);

      expect(response.body.message).toContain('Bulk retry rate limit exceeded');
    });
  });
});
