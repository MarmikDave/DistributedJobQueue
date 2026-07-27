import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { loadEnv } from './env.loader';

loadEnv();

export const getDatabaseConfig = (): TypeOrmModuleOptions => {
  const url =
    process.env.DATABASE_URL || 'mysql://root:root@localhost:3307/jobqueue';
  const poolSize =
    process.env.NODE_ENV === 'test'
      ? 5
      : parseInt(process.env.DATABASE_POOL_SIZE || '30', 10);

  return {
    type: 'mysql',
    url: url,
    autoLoadEntities: true,
    synchronize: false, // Always run migrations in dev and prod
    logging: process.env.DATABASE_LOGGING === 'true' ? true : ['error', 'warn'],
    extra: {
      connectionLimit: poolSize,
    },
  };
};
