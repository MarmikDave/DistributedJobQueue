import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, HttpStatus } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant } from './../src/infrastructure/database/entities/tenant.entity';
import { User } from './../src/infrastructure/database/entities/user.entity';
import { Queue } from './../src/infrastructure/database/entities/queue.entity';
import {
  Job,
  JobStatus,
} from './../src/infrastructure/database/entities/job.entity';
import { DeadLetterJob } from './../src/infrastructure/database/entities/dead-letter-job.entity';
import { RefreshToken } from './../src/infrastructure/database/entities/refresh-token.entity';
import { RedisService } from './../src/infrastructure/redis/redis.service';
import { v4 as uuidv4 } from 'uuid';
import * as bcrypt from 'bcrypt';

describe('Auth & Multi-tenancy (E2E)', () => {
  jest.setTimeout(30000);
  let app: INestApplication;
  let tenantRepo: Repository<Tenant>;
  let userRepo: Repository<User>;
  let queueRepo: Repository<Queue>;
  let jobRepo: Repository<Job>;
  let dlqRepo: Repository<DeadLetterJob>;
  let refreshTokenRepo: Repository<RefreshToken>;
  let redisService: RedisService;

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
    refreshTokenRepo = app.get(getRepositoryToken(RefreshToken));
    redisService = app.get(RedisService);
  });

  beforeEach(async () => {
    const redis = redisService.getClient();
    const keys = await redis.keys('login-attempts:*');
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /auth/register', () => {
    it('should successfully register a tenant and owner user', async () => {
      const email = `owner-${uuidv4().substring(0, 8)}@example.com`;
      const tenantName = `Tenant Reg ${uuidv4().substring(0, 8)}`;

      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          email,
          password: 'Password123!',
          tenantName,
        })
        .expect(HttpStatus.CREATED);

      expect(res.body).toHaveProperty('userId');
      expect(res.body).toHaveProperty('tenantId');

      // Verify db entities
      const tenant = await tenantRepo.findOne({
        where: { id: res.body.tenantId },
      });
      expect(tenant).toBeDefined();
      expect(tenant.name).toBe(tenantName);

      const user = await userRepo.findOne({ where: { id: res.body.userId } });
      expect(user).toBeDefined();
      expect(user.email).toBe(email.toLowerCase());
      expect(user.role).toBe('OWNER');
    });

    it('should conflict if tenant slug already exists', async () => {
      const tenantName = `Unique Tenant ${uuidv4().substring(0, 8)}`;

      // Register first time
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          email: 'first@example.com',
          password: 'Password123!',
          tenantName,
        })
        .expect(HttpStatus.CREATED);

      // Register second time with same name
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          email: 'second@example.com',
          password: 'Password123!',
          tenantName,
        })
        .expect(HttpStatus.CONFLICT);
    });
  });

  describe('POST /auth/login & Brute Force', () => {
    let email: string;
    let tenantId: string;
    let tenantSlug: string;

    beforeEach(async () => {
      const name = `Tenant Log ${uuidv4().substring(0, 8)}`;
      email = `user-log-${uuidv4().substring(0, 8)}@example.com`;
      const reg = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password: 'Password123!', tenantName: name })
        .expect(HttpStatus.CREATED);

      tenantId = reg.body.tenantId;
      const t = await tenantRepo.findOne({ where: { id: tenantId } });
      tenantSlug = t.slug;

      // Clear IP rate limit key in Redis
      const redis = redisService.getClient();
      await redis.del('login-attempts:127.0.0.1');
      await redis.del(`consecutive-failures:${reg.body.userId}`);
    });

    it('should login successfully and return access & refresh tokens', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'Password123!', tenantSlug })
        .expect(HttpStatus.OK);

      expect(res.body).toHaveProperty('accessToken');
      expect(res.body).toHaveProperty('refreshToken');
    });

    it('should throw 401 on invalid credentials', async () => {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'WrongPassword!', tenantSlug })
        .expect(HttpStatus.UNAUTHORIZED);
    });

    it('should lock user account after 5 consecutive failures', async () => {
      const user = await userRepo.findOne({
        where: { email: email.toLowerCase(), tenantId },
      });

      // Run 4 failures
      for (let i = 0; i < 4; i++) {
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email, password: 'WrongPassword!', tenantSlug })
          .expect(HttpStatus.UNAUTHORIZED);
      }

      // User should still be active
      let refreshedUser = await userRepo.findOne({ where: { id: user.id } });
      expect(refreshedUser.isActive).toBe(true);

      // 5th failure locks the account
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'WrongPassword!', tenantSlug })
        .expect(HttpStatus.UNAUTHORIZED);

      refreshedUser = await userRepo.findOne({ where: { id: user.id } });
      expect(refreshedUser.isActive).toBe(false);

      // Subsequent log in with correct password fails because account is locked
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'Password123!', tenantSlug })
        .expect(HttpStatus.UNAUTHORIZED);
    });

    it('should enforce IP-based rate limiting (10 attempts/15min)', async () => {
      // 10 attempts
      for (let i = 0; i < 10; i++) {
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email, password: 'WrongPassword!', tenantSlug })
          .expect(HttpStatus.UNAUTHORIZED);
      }

      // 11th attempt returns 429
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'WrongPassword!', tenantSlug })
        .expect(HttpStatus.TOO_MANY_REQUESTS);
    });
  });

  describe('POST /auth/refresh & Token Rotation (RTR)', () => {
    let email: string;
    let tenantSlug: string;
    let refreshToken: string;

    beforeEach(async () => {
      const name = `Tenant Ref ${uuidv4().substring(0, 8)}`;
      email = `user-ref-${uuidv4().substring(0, 8)}@example.com`;
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password: 'Password123!', tenantName: name })
        .expect(HttpStatus.CREATED);

      const t = await tenantRepo.findOne({ where: { name } });
      tenantSlug = t.slug;

      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'Password123!', tenantSlug })
        .expect(HttpStatus.OK);

      refreshToken = login.body.refreshToken;
    });

    it('should rotate both access and refresh tokens successfully', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken })
        .expect(HttpStatus.OK);

      expect(res.body).toHaveProperty('accessToken');
      expect(res.body).toHaveProperty('refreshToken');
      expect(res.body.refreshToken).not.toBe(refreshToken);
    });

    it('should detect token reuse and revoke all refresh tokens for the user', async () => {
      // 1st use works
      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken })
        .expect(HttpStatus.OK);

      const user = await userRepo.findOne({
        where: { email: email.toLowerCase() },
      });

      // Attempting to reuse the old refresh token (replay attack)
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken })
        .expect(HttpStatus.UNAUTHORIZED);

      // Verify that all refresh tokens for this user are now revoked
      const tokens = await refreshTokenRepo.find({
        where: { userId: user.id },
      });
      expect(tokens.every((t) => t.revoked)).toBe(true);

      // The newly issued refresh token from `res` should also be revoked/invalid now
      await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refreshToken: res.body.refreshToken })
        .expect(HttpStatus.UNAUTHORIZED);
    });
  });

  describe('POST /auth/logout & Access Blacklisting', () => {
    let email: string;
    let tenantSlug: string;
    let accessToken: string;

    beforeEach(async () => {
      const name = `Tenant Out ${uuidv4().substring(0, 8)}`;
      email = `user-out-${uuidv4().substring(0, 8)}@example.com`;
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password: 'Password123!', tenantName: name })
        .expect(HttpStatus.CREATED);

      const t = await tenantRepo.findOne({ where: { name } });
      tenantSlug = t.slug;

      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password: 'Password123!', tenantSlug })
        .expect(HttpStatus.OK);

      accessToken = login.body.accessToken;
    });

    it('should logout and blacklist the access token from subsequent requests', async () => {
      // Endpoint requires auth
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(HttpStatus.NO_CONTENT);

      // Subsequent access with blacklisted access token returns 401
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(HttpStatus.UNAUTHORIZED);
    });
  });

  describe('RBAC Protection & Multi-tenancy Isolation', () => {
    let tenantAId: string;
    let tenantBId: string;
    let tenantASlug: string;

    let tokenOwnerA: string;
    let tokenAdminA: string;
    let tokenDevA: string;
    let tokenViewerA: string;

    let queueAId: string;

    beforeAll(async () => {
      // Setup Tenant A
      const nameA = `Tenant RBAC A ${uuidv4().substring(0, 8)}`;
      const emailA = `owner-a-${uuidv4().substring(0, 8)}@example.com`;
      const regA = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: emailA, password: 'Password123!', tenantName: nameA })
        .expect(HttpStatus.CREATED);
      tenantAId = regA.body.tenantId;

      const tA = await tenantRepo.findOne({ where: { id: tenantAId } });
      tenantASlug = tA.slug;

      // Seed Queue in Tenant A
      const queueA = new Queue();
      queueA.id = uuidv4();
      queueA.tenantId = tenantAId;
      queueA.name = 'rbac-queue-a';
      queueA.maxConcurrency = 2;
      queueA.maxRetries = 2;
      queueA.defaultPriority = 5;
      await queueRepo.save(queueA);
      queueAId = queueA.id;

      // Seed DLQ job in Tenant A
      const jobA = new Job();
      jobA.id = uuidv4();
      jobA.tenantId = tenantAId;
      jobA.queueId = queueAId;
      jobA.status = JobStatus.DEAD_LETTER;
      jobA.priority = 5;
      jobA.payload = { data: 'test' };
      jobA.maxAttempts = 3;
      jobA.attemptCount = 3;
      await jobRepo.save(jobA);

      const dlqA = new DeadLetterJob();
      dlqA.id = uuidv4();
      dlqA.tenantId = tenantAId;
      dlqA.jobId = jobA.id;
      dlqA.queueId = queueAId;
      dlqA.payload = { data: 'test' };
      dlqA.lastError = 'Some error';
      dlqA.totalAttempts = 3;
      dlqA.movedAt = new Date();
      await dlqRepo.save(dlqA);

      // Create logins for each role in Tenant A
      const registerUserWithRole = async (
        role: 'ADMIN' | 'DEVELOPER' | 'VIEWER',
      ) => {
        const uEmail = `user-${role.toLowerCase()}-${uuidv4().substring(0, 8)}@example.com`;
        const user = new User();
        user.id = uuidv4();
        user.tenantId = tenantAId;
        user.email = uEmail;
        user.passwordHash = await bcrypt.hash('Password123!', 12);
        user.role = role;
        user.isActive = true;
        await userRepo.save(user);

        const login = await request(app.getHttpServer())
          .post('/auth/login')
          .send({
            email: uEmail,
            password: 'Password123!',
            tenantSlug: tenantASlug,
          })
          .expect(HttpStatus.OK);
        return login.body.accessToken;
      };

      const loginOwner = await request(app.getHttpServer())
        .post('/auth/login')
        .send({
          email: emailA,
          password: 'Password123!',
          tenantSlug: tenantASlug,
        })
        .expect(HttpStatus.OK);
      tokenOwnerA = loginOwner.body.accessToken;

      tokenAdminA = await registerUserWithRole('ADMIN');
      tokenDevA = await registerUserWithRole('DEVELOPER');
      tokenViewerA = await registerUserWithRole('VIEWER');

      // Setup Tenant B
      const nameB = `Tenant RBAC B ${uuidv4().substring(0, 8)}`;
      const emailB = `owner-b-${uuidv4().substring(0, 8)}@example.com`;
      const regB = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: emailB, password: 'Password123!', tenantName: nameB })
        .expect(HttpStatus.CREATED);
      tenantBId = regB.body.tenantId;
    });

    it('should reject VIEWER role from modifying DLQ (returns 403)', async () => {
      // VIEW_JOBS_METRICS (GET) is allowed
      await request(app.getHttpServer())
        .get(`/api/v1/queues/${queueAId}/dlq`)
        .set('Authorization', `Bearer ${tokenViewerA}`)
        .expect(HttpStatus.OK);

      // RETRY_DLQ_JOB (POST) is forbidden for VIEWER
      await request(app.getHttpServer())
        .post(`/api/v1/queues/${queueAId}/dlq/bulk-retry`)
        .send({ jobIds: [] })
        .set('Authorization', `Bearer ${tokenViewerA}`)
        .expect(HttpStatus.FORBIDDEN);
    });

    it('should allow DEVELOPER and ADMIN to retry DLQ jobs', async () => {
      // DEVELOPER is allowed to retry
      await request(app.getHttpServer())
        .post(`/api/v1/queues/${queueAId}/dlq/bulk-retry`)
        .send({ jobIds: [] })
        .set('Authorization', `Bearer ${tokenDevA}`)
        .expect(HttpStatus.OK);

      // ADMIN is allowed to retry
      await request(app.getHttpServer())
        .post(`/api/v1/queues/${queueAId}/dlq/bulk-retry`)
        .send({ jobIds: [] })
        .set('Authorization', `Bearer ${tokenAdminA}`)
        .expect(HttpStatus.OK);
    });

    it('should deny Tenant B from querying Tenant A queues/jobs (returns 404 or empty because of SQL WHERE isolation)', async () => {
      // Register an OWNER in Tenant B
      const tB = await tenantRepo.findOne({ where: { id: tenantBId } });
      const emailB = `owner-b-login-${uuidv4().substring(0, 8)}@example.com`;
      const userB = new User();
      userB.id = uuidv4();
      userB.tenantId = tenantBId;
      userB.email = emailB;
      userB.passwordHash = await bcrypt.hash('Password123!', 12);
      userB.role = 'OWNER';
      userB.isActive = true;
      await userRepo.save(userB);

      const loginB = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: emailB, password: 'Password123!', tenantSlug: tB.slug })
        .expect(HttpStatus.OK);
      const tokenOwnerB = loginB.body.accessToken;

      // Querying Tenant A's queue DLQ using Tenant B's credentials should return empty/no items, or filter out
      const res = await request(app.getHttpServer())
        .get(`/api/v1/queues/${queueAId}/dlq`)
        .set('Authorization', `Bearer ${tokenOwnerB}`)
        .expect(HttpStatus.OK);

      // Because Tenant B context is injected, SQL query for Tenant A queueId returns 0 items (isolation)
      expect(res.body.items).toHaveLength(0);
      expect(res.body.total).toBe(0);
    });

    describe('User Management (E2E)', () => {
      let createdUserId: string;

      it('should allow OWNER/ADMIN to create users and reject other roles', async () => {
        const newUserEmail = `new-user-${uuidv4().substring(0, 8)}@example.com`;

        // Dev user is forbidden from creating users
        await request(app.getHttpServer())
          .post('/api/v1/users')
          .set('Authorization', `Bearer ${tokenDevA}`)
          .send({
            email: newUserEmail,
            password: 'Password123!',
            role: 'DEVELOPER',
          })
          .expect(HttpStatus.FORBIDDEN);

        // Admin user is allowed to create users
        const res = await request(app.getHttpServer())
          .post('/api/v1/users')
          .set('Authorization', `Bearer ${tokenAdminA}`)
          .send({
            email: newUserEmail,
            password: 'Password123!',
            role: 'DEVELOPER',
          })
          .expect(HttpStatus.CREATED);

        expect(res.body).toHaveProperty('id');
        expect(res.body.email).toBe(newUserEmail.toLowerCase());
        expect(res.body.role).toBe('DEVELOPER');
        expect(res.body).not.toHaveProperty('passwordHash');
        createdUserId = res.body.id;
      });

      it('should allow OWNER/ADMIN to list and update users', async () => {
        // List users
        const listRes = await request(app.getHttpServer())
          .get('/api/v1/users')
          .set('Authorization', `Bearer ${tokenOwnerA}`)
          .expect(HttpStatus.OK);

        expect(listRes.body.length).toBeGreaterThan(0);
        expect(listRes.body.some((u: any) => u.id === createdUserId)).toBe(
          true,
        );

        // Update user active status
        const updateRes = await request(app.getHttpServer())
          .patch(`/api/v1/users/${createdUserId}`)
          .set('Authorization', `Bearer ${tokenAdminA}`)
          .send({ isActive: false })
          .expect(HttpStatus.OK);

        expect(updateRes.body.isActive).toBe(false);
      });

      it('should allow OWNER/ADMIN to delete users', async () => {
        await request(app.getHttpServer())
          .delete(`/api/v1/users/${createdUserId}`)
          .set('Authorization', `Bearer ${tokenAdminA}`)
          .expect(HttpStatus.NO_CONTENT);

        // Verify deleted
        const listRes = await request(app.getHttpServer())
          .get('/api/v1/users')
          .set('Authorization', `Bearer ${tokenOwnerA}`)
          .expect(HttpStatus.OK);

        expect(listRes.body.some((u: any) => u.id === createdUserId)).toBe(
          false,
        );
      });
    });

    describe('Tenant Encryption Key Rotation (E2E)', () => {
      it('should allow OWNER to rotate keys and deny non-OWNER', async () => {
        // Dev is denied
        await request(app.getHttpServer())
          .post('/api/v1/tenants/rotate-key')
          .set('Authorization', `Bearer ${tokenDevA}`)
          .expect(HttpStatus.FORBIDDEN);

        // Admin is denied
        await request(app.getHttpServer())
          .post('/api/v1/tenants/rotate-key')
          .set('Authorization', `Bearer ${tokenAdminA}`)
          .expect(HttpStatus.FORBIDDEN);

        // Owner is allowed
        const res = await request(app.getHttpServer())
          .post('/api/v1/tenants/rotate-key')
          .set('Authorization', `Bearer ${tokenOwnerA}`)
          .expect(HttpStatus.OK);

        expect(res.body.success).toBe(true);
      });
    });
  });
});
