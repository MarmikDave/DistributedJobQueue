import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { CommandBus } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Job, JobStatus } from '../infrastructure/database/entities/job.entity';
import { RedisService } from '../infrastructure/redis/redis.service';
import { HeartbeatService } from './heartbeat.service';
import { JobExecutor } from './job-executor';
import { MarkJobReservedCommand } from '../modules/jobs/commands/mark-job-reserved.command';
import { MarkJobProcessingCommand } from '../modules/jobs/commands/mark-job-processing.command';
import { CompleteJobCommand } from '../modules/jobs/commands/complete-job.command';
import { FailJobCommand } from '../modules/jobs/commands/fail-job.command';
import { emailQueueHandler } from './handlers/email-queue.handler';
import { Tenant } from '../infrastructure/database/entities/tenant.entity';
import { EncryptionService } from '../infrastructure/auth/encryption.service';
import * as fs from 'fs';
import * as path from 'path';

interface StreamMessage {
  jobId: string;
  streamMessageId: string;
  attempt: number;
  maxAttempts: number;
  tier: 'high' | 'normal' | 'low';
}

@Injectable()
export class WorkerRunner implements OnModuleInit {
  private readonly logger = new Logger(WorkerRunner.name);
  private isRunning = false;
  private isPaused = false;
  private inFlightJobs = new Set<string>();
  private workerId = '';
  private tenantId = '';
  private bufferedUpdates: any[] = [];

  constructor(
    private readonly commandBus: CommandBus,
    private readonly redisService: RedisService,
    private readonly heartbeatService: HeartbeatService,
    private readonly jobExecutor: JobExecutor,
    @InjectRepository(Job)
    private readonly jobRepo: Repository<Job>,
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    private readonly encryptionService: EncryptionService,
  ) {}

  onModuleInit() {
    // Register the email queue handler explicitly (as fallback/default)
    this.jobExecutor.register('email', emailQueueHandler);

    // Dynamically load handlers from the handlers folder
    try {
      const handlersDir = path.join(__dirname, 'handlers');
      if (fs.existsSync(handlersDir)) {
        const files = fs.readdirSync(handlersDir);
        for (const file of files) {
          if (
            (file.endsWith('.handler.ts') || file.endsWith('.handler.js')) &&
            !file.endsWith('.spec.ts') &&
            !file.endsWith('.spec.js')
          ) {
            const queueName = file.split('-queue.handler')[0];
            const modulePath = `./handlers/${file.replace(/\.(ts|js)$/, '')}`;

            const handlerModule = require(modulePath);
            const queueNameCamel = queueName.replace(/-([a-z])/g, (g) =>
              g[1].toUpperCase(),
            );
            const handlerName = `${queueNameCamel}QueueHandler`;
            const handler =
              handlerModule[handlerName] ||
              handlerModule.default ||
              Object.values(handlerModule).find((v) => typeof v === 'function');

            if (typeof handler === 'function') {
              this.jobExecutor.register(queueName, handler);
            }
          }
        }
      }
    } catch (err: any) {
      this.logger.error(
        `Failed to dynamically load handlers: ${err.message}`,
        err.stack,
      );
    }
  }

  async getTenantIds(): Promise<string[]> {
    const envTenant = process.env.TENANT_ID;
    if (envTenant && envTenant !== 'all') {
      return [envTenant];
    }
    const tenants = await this.tenantRepo.find({ where: { isActive: true } });
    return tenants.map((t) => t.id);
  }

  async start(workerId: string): Promise<void> {
    this.workerId = workerId;
    this.isRunning = true;

    // Start heartbeat timer
    this.heartbeatService.startHeartbeat(
      workerId,
      () => this.getTenantIds(),
      () => this.inFlightJobs.size,
    );

    const queueNamesString = process.env.WORKER_QUEUES || 'email';
    const queueNames = queueNamesString
      .split(',')
      .map((q) => q.trim())
      .filter((q) => q.length > 0);
    const maxConcurrency = parseInt(
      process.env.WORKER_MAX_CONCURRENCY || '5',
      10,
    );

    this.logger.log(
      `WorkerRunner started for ID: ${workerId}, maxConcurrency: ${maxConcurrency}`,
    );

    const redis = this.redisService.getClient();

    while (this.isRunning) {
      if (this.isPaused) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }

      // Check concurrency slots (Backpressure)
      if (this.inFlightJobs.size >= maxConcurrency) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        continue;
      }

      let polledAny = false;
      const tenantIds = await this.getTenantIds();

      for (const tenantId of tenantIds) {
        // Check dashboard-triggered worker pause for this specific tenant (Phase 8)
        const myStatus = await redis.hget(
          `worker:{${tenantId}}:${this.workerId}`,
          'status',
        );
        if (myStatus === 'PAUSED') {
          continue;
        }

        for (const queueName of queueNames) {
          // Check if queue is paused (FR-W4)
          const isQueuePaused = await redis.get(
            `queue-paused:{${tenantId}:${queueName}}`,
          );
          if (isQueuePaused === 'true' || isQueuePaused === '1') {
            continue;
          }

          const slots = maxConcurrency - this.inFlightJobs.size;
          if (slots <= 0) break;

          try {
            const messages = await this.pollWithPriorityForTenant(
              tenantId,
              this.workerId,
              queueName,
              slots,
            );
            if (messages.length > 0) {
              polledAny = true;
              for (const msg of messages) {
                // Do NOT await - process concurrently up to maxConcurrency
                this.processMessageForTenant(
                  tenantId,
                  this.workerId,
                  queueName,
                  msg,
                ).catch((err) => {
                  this.logger.error(
                    `Error processing message: ${err.message}`,
                    err.stack,
                  );
                });
              }
            }
          } catch (err: any) {
            this.logger.error(
              `Polling loop error for tenant ${tenantId} queue ${queueName}: ${err.message}`,
              err.stack,
            );
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        }

        const slots = maxConcurrency - this.inFlightJobs.size;
        if (slots <= 0) break;
      }

      // Small cooldown to prevent CPU thrashing when all streams are empty
      if (!polledAny) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  }

  private async pollWithPriorityForTenant(
    tenantId: string,
    workerId: string,
    queueName: string,
    count: number,
  ): Promise<StreamMessage[]> {
    const redis = this.redisService.getClient();
    const tiers: Array<'high' | 'normal' | 'low'> = ['high', 'normal', 'low'];

    for (const tier of tiers) {
      const streamKey = `queue:{${tenantId}:${queueName}}:${tier}`;

      // XREADGROUP GROUP workers workerId COUNT count BLOCK 100 STREAMS streamKey >
      const results = await redis.xreadgroup(
        'GROUP',
        'workers',
        workerId,
        'COUNT',
        count,
        'BLOCK',
        100,
        'STREAMS',
        streamKey,
        '>',
      );

      if (results && results.length > 0) {
        return this.parseStreamMessages(results, tier);
      }
    }

    return [];
  }

  private parseStreamMessages(
    results: any[],
    tier: 'high' | 'normal' | 'low',
  ): StreamMessage[] {
    const messages: StreamMessage[] = [];

    for (const streamData of results) {
      const msgsData = streamData[1];
      for (const msg of msgsData) {
        const streamMessageId = msg[0];
        const fields = msg[1];

        let jobId = '';
        let attempt = 0;
        let maxAttempts = 3;

        for (let i = 0; i < fields.length; i += 2) {
          const key = fields[i];
          const val = fields[i + 1];
          if (key === 'job_id') {
            jobId = val;
          } else if (key === 'attempt') {
            attempt = parseInt(val, 10);
          } else if (key === 'max_attempts') {
            maxAttempts = parseInt(val, 10);
          }
        }

        if (jobId) {
          messages.push({
            jobId,
            streamMessageId,
            attempt,
            maxAttempts,
            tier,
          });
        }
      }
    }

    return messages;
  }

  private async processMessageForTenant(
    tenantId: string,
    workerId: string,
    queueName: string,
    msg: StreamMessage,
  ): Promise<void> {
    const { jobId, streamMessageId, attempt, tier } = msg;
    this.inFlightJobs.add(jobId);

    const startTime = Date.now();
    const currentAttempt = attempt + 1;
    let timeoutId: NodeJS.Timeout | null = null;

    try {
      // 1. Fetch job to check status before applying any locks (resolves cancelled job stream cleanup)
      const job = await this.jobRepo.findOne({
        where: { id: jobId, tenantId },
      });

      if (!job) {
        this.logger.warn(
          `Job ${jobId} not found in MySQL. Skipping and acknowledging.`,
        );
        const redis = this.redisService.getClient();
        await redis.xack(
          `queue:{${tenantId}:${queueName}}:${tier}`,
          'workers',
          streamMessageId,
        );
        return;
      }

      if (
        job.status === JobStatus.CANCELLED ||
        job.status === JobStatus.COMPLETED ||
        job.status === JobStatus.EXPIRED ||
        job.status === JobStatus.DEAD_LETTER
      ) {
        this.logger.log(
          `Job ${jobId} is in status ${job.status}. Skipping and acknowledging.`,
        );
        const redis = this.redisService.getClient();
        await redis.xack(
          `queue:{${tenantId}:${queueName}}:${tier}`,
          'workers',
          streamMessageId,
        );
        return;
      }

      // 2. Mark as RESERVED (Brief transitional state)
      await this.commandBus.execute(
        new MarkJobReservedCommand(tenantId, jobId, workerId),
      );

      // 3. Mark as PROCESSING (atomic update with optimistic locking)
      await this.commandBus.execute(
        new MarkJobProcessingCommand(tenantId, jobId, workerId, currentAttempt),
      );

      // Fetch tenant encryption info
      const tenant = await this.tenantRepo.findOne({ where: { id: tenantId } });

      let decryptedPayload = job.payload;
      if (job.payload && job.payload._isEncrypted && tenant?.encryptionKey) {
        try {
          decryptedPayload = this.encryptionService.decrypt(
            job.payload,
            tenant.encryptionKey,
          );
        } catch (err: any) {
          throw new Error(`Failed to decrypt job payload: ${err.message}`);
        }
      }

      // 4. TTL check - discard if expired
      if (job.ttlSeconds && job.createdAt) {
        const expiresAt = job.createdAt.getTime() + job.ttlSeconds * 1000;
        if (Date.now() > expiresAt) {
          this.logger.warn(`Discarding job ${jobId} due to TTL expiration`);

          // Acknowledge in Redis stream
          const redis = this.redisService.getClient();
          const streamKey = `queue:{${tenantId}:${queueName}}:${tier}`;
          await redis.xack(streamKey, 'workers', streamMessageId);

          // Update job status to EXPIRED in MySQL
          job.status = JobStatus.EXPIRED;
          job.result = { error: 'TTL expired' };
          job.completedAt = new Date();
          await this.jobRepo.save(job);
          return;
        }
      }

      // 5. Execute handler with timeout promise race
      const timeoutMs = job.timeoutSeconds
        ? job.timeoutSeconds * 1000
        : parseInt(process.env.JOB_TIMEOUT_MS || '30000', 10);

      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () =>
            reject(new Error(`Job execution timed out after ${timeoutMs}ms`)),
          timeoutMs,
        );
      });

      const result = await Promise.race([
        this.jobExecutor.execute(queueName, decryptedPayload),
        timeoutPromise,
      ]);

      if (timeoutId) {
        clearTimeout(timeoutId);
      }

      // 6. Success Path
      const durationMs = Date.now() - startTime;
      try {
        await this.commandBus.execute(
          new CompleteJobCommand(
            tenantId,
            jobId,
            workerId,
            streamMessageId,
            tier,
            queueName,
            result as Record<string, unknown> | null,
            durationMs,
          ),
        );
      } catch (cmdErr: any) {
        this.logger.warn(
          `Failed to execute CompleteJobCommand for ${jobId} (DB down?): ${cmdErr.message}. Buffering update.`,
        );
        this.bufferedUpdates.push({
          type: 'complete',
          tenantId,
          jobId,
          workerId,
          streamMessageId,
          tier,
          queueName,
          result: result as Record<string, unknown> | null,
          durationMs,
        });
      }
    } catch (err: any) {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }

      // 7. Failure Path (includes timeouts)
      const durationMs = Date.now() - startTime;
      this.logger.warn(`Job ${jobId} failed during execution: ${err.message}`);
      try {
        await this.commandBus.execute(
          new FailJobCommand(
            tenantId,
            jobId,
            workerId,
            streamMessageId,
            tier,
            queueName,
            err,
            durationMs,
          ),
        );
      } catch (cmdErr: any) {
        this.logger.warn(
          `Failed to execute FailJobCommand for ${jobId} (DB down?): ${cmdErr.message}. Buffering update.`,
        );
        this.bufferedUpdates.push({
          type: 'fail',
          tenantId,
          jobId,
          workerId,
          streamMessageId,
          tier,
          queueName,
          error: err,
          durationMs,
        });
      }
    } finally {
      this.inFlightJobs.delete(jobId);
    }
  }

  async drain(): Promise<void> {
    this.logger.log('Worker Runner draining — stopping new job acceptance');
    this.isRunning = false;
  }

  async waitForInFlight(): Promise<void> {
    const maxWaitMs = parseInt(
      process.env.WORKER_DRAIN_TIMEOUT_MS || '120000',
      10,
    );
    const pollIntervalMs = 500;
    const startTime = Date.now();

    while (this.inFlightJobs.size > 0) {
      if (Date.now() - startTime > maxWaitMs) {
        this.logger.warn(
          `Drain timeout reached. forcing shutdown with ${this.inFlightJobs.size} in-flight jobs remaining.`,
        );
        break;
      }
      this.logger.log(
        `Waiting for ${this.inFlightJobs.size} in-flight jobs to complete...`,
      );
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }

    this.heartbeatService.stopHeartbeat();
  }

  @Interval(5000)
  async processBufferedUpdates(): Promise<void> {
    if (this.bufferedUpdates.length === 0) {
      return;
    }

    this.logger.log(
      `Processing ${this.bufferedUpdates.length} buffered worker status updates...`,
    );
    const remaining: any[] = [];

    for (const update of this.bufferedUpdates) {
      try {
        if (update.type === 'complete') {
          await this.commandBus.execute(
            new CompleteJobCommand(
              update.tenantId,
              update.jobId,
              update.workerId,
              update.streamMessageId,
              update.tier,
              update.queueName,
              update.result,
              update.durationMs,
            ),
          );
        } else {
          await this.commandBus.execute(
            new FailJobCommand(
              update.tenantId,
              update.jobId,
              update.workerId,
              update.streamMessageId,
              update.tier,
              update.queueName,
              update.error,
              update.durationMs,
            ),
          );
        }
        this.logger.log(
          `Successfully replayed buffered ${update.type} update for job ${update.jobId}`,
        );
      } catch (err: any) {
        this.logger.error(
          `Replaying buffered update failed for job ${update.jobId}: ${err.message}`,
        );
        remaining.push(update);
      }
    }

    this.bufferedUpdates = remaining;
  }
}
