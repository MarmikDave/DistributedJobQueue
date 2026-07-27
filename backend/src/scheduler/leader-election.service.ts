import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { RedisService } from '../infrastructure/redis/redis.service';
import * as os from 'os';

@Injectable()
export class LeaderElectionService implements OnModuleDestroy {
  private readonly logger = new Logger(LeaderElectionService.name);
  private readonly LOCK_KEY = 'scheduler-lock';
  private readonly LOCK_TTL_SECONDS = 30;
  private readonly RENEW_INTERVAL_MS = 10000;

  private isLeader = false;
  private instanceId = '';
  private renewIntervalId: NodeJS.Timeout | null = null;

  constructor(private readonly redisService: RedisService) {
    this.instanceId =
      process.env.INSTANCE_ID || `${os.hostname()}-${process.pid}`;
  }

  async start(): Promise<void> {
    await this.tryAcquire();
    // Attempt to acquire/renew lock every 10 seconds
    this.renewIntervalId = setInterval(
      () => this.tryAcquire(),
      this.RENEW_INTERVAL_MS,
    );
  }

  async stop(): Promise<void> {
    if (this.renewIntervalId) {
      clearInterval(this.renewIntervalId);
      this.renewIntervalId = null;
    }

    if (this.isLeader) {
      try {
        const redis = this.redisService.getClient();
        // Only delete the lock if we are the ones who hold it
        const currentHolder = await redis.get(this.LOCK_KEY);
        if (currentHolder === this.instanceId) {
          await redis.del(this.LOCK_KEY);
          this.logger.log(
            `Released leadership lock for instance: ${this.instanceId}`,
          );
        }
      } catch (err: any) {
        this.logger.error(`Failed to release leadership lock: ${err.message}`);
      }
      this.isLeader = false;
    }
  }

  onModuleDestroy() {
    this.stop().catch((err) => {
      this.logger.error(`Error in stop on destroy: ${err.message}`);
    });
  }

  private async tryAcquire(): Promise<void> {
    try {
      const redis = this.redisService.getClient();

      // SET NX EX: atomic set-if-not-exists with TTL
      const result = await redis.set(
        this.LOCK_KEY,
        this.instanceId,
        'EX',
        this.LOCK_TTL_SECONDS,
        'NX',
      );

      if (result === 'OK') {
        if (!this.isLeader) {
          this.logger.log(
            `This instance (${this.instanceId}) is now the scheduler leader`,
          );
        }
        this.isLeader = true;
      } else {
        // Check if we already hold the lock (renewal)
        const currentHolder = await redis.get(this.LOCK_KEY);
        if (currentHolder === this.instanceId) {
          // Renew the TTL
          await redis.expire(this.LOCK_KEY, this.LOCK_TTL_SECONDS);
          this.isLeader = true;
        } else {
          if (this.isLeader) {
            this.logger.warn(
              `Lost scheduler leadership — another instance took over (${currentHolder})`,
            );
          }
          this.isLeader = false;
        }
      }
    } catch (err: any) {
      this.logger.error(`Error during leader election: ${err.message}`);
      this.isLeader = false;
    }
  }

  get amLeader(): boolean {
    return this.isLeader;
  }

  getInstanceId(): string {
    return this.instanceId;
  }
}
