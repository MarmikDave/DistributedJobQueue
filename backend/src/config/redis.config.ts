import { RedisOptions } from 'ioredis';
import { loadEnv } from './env.loader';

loadEnv();

export interface RedisConfig {
  mode: 'standalone' | 'sentinel' | 'cluster';
  url: string;
  options: RedisOptions;
  streamMaxLen: number;
  clusterNodes: { host: string; port: number }[];
  sentinels: { host: string; port: number }[];
  sentinelName: string;
}

export const getRedisConfig = (): RedisConfig => {
  const mode = (process.env.REDIS_MODE || 'standalone') as
    'standalone' | 'sentinel' | 'cluster';

  const clusterNodes = (process.env.REDIS_CLUSTER_NODES || '')
    .split(',')
    .filter(Boolean)
    .map((node) => {
      const [host, port] = node.split(':');
      return { host, port: parseInt(port || '6379', 10) };
    });

  const sentinels = (process.env.REDIS_SENTINEL_HOSTS || '')
    .split(',')
    .filter(Boolean)
    .map((s) => {
      const [host, port] = s.split(':');
      return { host, port: parseInt(port || '26379', 10) };
    });

  return {
    mode,
    url: process.env.REDIS_URL || 'redis://localhost:6379',
    options: {
      maxRetriesPerRequest: null, // Required for XREADGROUP blocking operations
      enableReadyCheck: false,
    },
    streamMaxLen: parseInt(process.env.REDIS_STREAM_MAX_LEN || '10000', 10),
    clusterNodes:
      clusterNodes.length > 0
        ? clusterNodes
        : [{ host: '127.0.0.1', port: 6379 }],
    sentinels:
      sentinels.length > 0 ? sentinels : [{ host: '127.0.0.1', port: 26379 }],
    sentinelName: process.env.REDIS_SENTINEL_NAME || 'mymaster',
  };
};
