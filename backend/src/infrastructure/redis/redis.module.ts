import { Module, Global, Logger } from '@nestjs/common';
import Redis, { Cluster } from 'ioredis';
import { getRedisConfig } from '../../config/redis.config';
import { RedisService } from './redis.service';

const redisLogger = new Logger('RedisClient');

/** Attaches a no-throw error handler so Node never raises an uncaught exception
 *  when the connection closes during app shutdown (e.g., between E2E test suites). */
function attachErrorHandler(client: Redis | Cluster): Redis | Cluster {
  client.on('error', (err: Error) => {
    // 'Connection is closed' / 'Pool is closed' are expected during app teardown.
    const msg = err?.message ?? '';
    const isExpected =
      msg.includes('Connection is closed') ||
      msg.includes('ECONNREFUSED') ||
      msg.includes('Pool is closed');
    if (!isExpected) {
      redisLogger.error(`Redis client error: ${msg}`);
    }
  });
  return client;
}

@Global()
@Module({
  providers: [
    {
      provide: 'REDIS_CLIENT',
      useFactory: () => {
        const config = getRedisConfig();

        if (config.mode === 'cluster') {
          return attachErrorHandler(
            new Cluster(config.clusterNodes, {
              redisOptions: config.options,
            }),
          );
        }

        if (config.mode === 'sentinel') {
          return attachErrorHandler(
            new Redis({
              sentinels: config.sentinels,
              name: config.sentinelName,
              ...config.options,
            }),
          );
        }

        // Default standalone
        return attachErrorHandler(new Redis(config.url, config.options));
      },
    },
    RedisService,
  ],
  exports: ['REDIS_CLIENT', RedisService],
})
export class RedisModule {}

