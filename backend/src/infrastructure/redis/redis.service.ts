import {
  Injectable,
  Inject,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import Redis, { Cluster } from 'ioredis';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);

  constructor(
    @Inject('REDIS_CLIENT') private readonly redisClient: Redis | Cluster,
  ) {}

  async onModuleDestroy() {
    this.logger.log('Disconnecting Redis client...');
    try {
      await this.redisClient.quit();
    } catch (err: any) {
      // Suppress expected errors during shutdown (e.g., socket already closed)
      this.logger.debug(`Redis quit error (expected during shutdown): ${err?.message}`);
    }
  }

  async onModuleInit() {
    this.logger.log('Loading Redis Lua scripts...');
    this.defineLuaCommand('rateLimit', 'rate-limit.lua', 1);
    this.defineLuaCommand('dedupCheck', 'dedup-check.lua', 1);
    this.defineLuaCommand('promoteDelayed', 'promote-delayed.lua', 2);
  }

  private defineLuaCommand(
    name: string,
    filename: string,
    numberOfKeys: number,
  ) {
    try {
      // Resolve path in build/dist environment (where lua files are copied)
      const scriptPath = path.resolve(__dirname, 'lua-scripts', filename);
      const luaScript = fs.readFileSync(scriptPath, 'utf8');

      this.redisClient.defineCommand(name, {
        numberOfKeys,
        lua: luaScript,
      });
      this.logger.log(`Successfully registered Lua command: ${name}`);
    } catch (error) {
      this.logger.error(
        `Failed to register Lua command: ${name} from ${filename}. Error: ${error.message}`,
      );
      throw error;
    }
  }

  getClient(): Redis | Cluster {
    return this.redisClient;
  }

  async runRateLimit(
    key: string,
    nowMs: number,
    windowMs: number,
    limitCount: number,
  ): Promise<number> {
    return (this.redisClient as any).rateLimit(
      key,
      nowMs,
      windowMs,
      limitCount,
    );
  }

  async runDedupCheck(
    key: string,
    idempotencyKey: string,
    nowMs: number,
    ttlMs: number,
    jobId: string,
  ): Promise<string> {
    return (this.redisClient as any).dedupCheck(
      key,
      idempotencyKey,
      nowMs,
      ttlMs,
      jobId,
    );
  }

  async runPromoteDelayed(
    delayedKey: string,
    targetStreamPrefixKey: string,
    nowMs: number,
    batchSize: number,
  ): Promise<string[]> {
    return (this.redisClient as any).promoteDelayed(
      delayedKey,
      targetStreamPrefixKey,
      nowMs,
      batchSize,
    );
  }
}
