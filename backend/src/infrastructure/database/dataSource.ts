import { DataSource } from 'typeorm';
import * as fs from 'fs';
import * as path from 'path';
import { loadEnv } from '../../config/env.loader';
import { Tenant } from './entities/tenant.entity';
import { User } from './entities/user.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { Queue } from './entities/queue.entity';
import { Job } from './entities/job.entity';
import { JobAttempt } from './entities/job-attempt.entity';
import { Worker } from './entities/worker.entity';
import { DeadLetterJob } from './entities/dead-letter-job.entity';
import { RateLimitRule } from './entities/rate-limit-rule.entity';
import { AuditLog } from './entities/audit-log.entity';

// Load environment variables dynamically
loadEnv();

export default new DataSource({
  type: 'mysql',
  url: process.env.DATABASE_URL || 'mysql://root:root@localhost:3306/jobqueue',
  entities: [
    Tenant,
    User,
    RefreshToken,
    Queue,
    Job,
    JobAttempt,
    Worker,
    DeadLetterJob,
    RateLimitRule,
    AuditLog,
  ],
  migrations: [path.join(__dirname, 'migrations', '*{.ts,.js}')],
  synchronize: false,
});
