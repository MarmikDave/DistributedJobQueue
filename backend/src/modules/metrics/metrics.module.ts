import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  PrometheusModule,
  makeCounterProvider,
  makeGaugeProvider,
  makeHistogramProvider,
} from '@willsoto/nestjs-prometheus';
import { MetricsCollector } from './metrics.collector';
import { MetricsSamplerService } from './metrics-sampler.service';
import { Tenant } from '../../infrastructure/database/entities/tenant.entity';
import { Queue } from '../../infrastructure/database/entities/queue.entity';
import { DeadLetterJob } from '../../infrastructure/database/entities/dead-letter-job.entity';
import { Worker } from '../../infrastructure/database/entities/worker.entity';
import { RedisModule } from '../../infrastructure/redis/redis.module';

@Module({
  imports: [
    CqrsModule,
    ScheduleModule.forRoot(),
    RedisModule,
    TypeOrmModule.forFeature([Tenant, Queue, DeadLetterJob, Worker]),
    PrometheusModule.register({
      path: '/metrics',
      defaultMetrics: {
        enabled: true,
      },
    }),
  ],
  providers: [
    MetricsCollector,
    MetricsSamplerService,

    makeGaugeProvider({
      name: 'job_queue_depth',
      help: 'Current depth of jobs waiting in the queue stream',
      labelNames: ['tenant', 'queue', 'tier'],
    }),

    makeCounterProvider({
      name: 'jobs_processed_total',
      help: 'Total number of jobs processed',
      labelNames: ['tenant', 'queue', 'status'],
    }),

    makeHistogramProvider({
      name: 'job_processing_duration_ms',
      help: 'Duration of job execution in milliseconds',
      labelNames: ['tenant', 'queue'],
      buckets: [10, 50, 100, 200, 500, 1000, 5000, 10000, 30000, 60000],
    }),

    makeGaugeProvider({
      name: 'worker_active_jobs',
      help: 'Number of active concurrent jobs processed by the worker',
      labelNames: ['tenant', 'worker_id', 'queue'],
    }),

    makeGaugeProvider({
      name: 'dlq_depth',
      help: 'Number of jobs currently sitting in the Dead Letter Queue',
      labelNames: ['tenant', 'queue'],
    }),

    makeGaugeProvider({
      name: 'redis_stream_length',
      help: 'Total messages currently stored in the underlying Redis Stream',
      labelNames: ['tenant', 'queue_name', 'tier'],
    }),

    makeHistogramProvider({
      name: 'job_end_to_end_latency_ms',
      help: 'End-to-end latency from job enqueue to completion in milliseconds',
      labelNames: ['tenant', 'queue'],
      buckets: [100, 500, 1000, 2000, 5000, 10000, 30000, 60000, 120000],
    }),

    makeGaugeProvider({
      name: 'redis_pel_size',
      help: 'Number of pending (unacknowledged) entries in Redis stream consumer groups',
      labelNames: ['tenant', 'queue_name', 'tier'],
    }),

    makeGaugeProvider({
      name: 'db_pool_active_connections',
      help: 'Number of active database connections in the pool',
      labelNames: [],
    }),

    makeGaugeProvider({
      name: 'db_pool_idle_connections',
      help: 'Number of idle database connections in the pool',
      labelNames: [],
    }),

    makeGaugeProvider({
      name: 'db_pool_waiting_connections',
      help: 'Number of connection requests waiting for a free pool slot',
      labelNames: [],
    }),

    makeGaugeProvider({
      name: 'worker_registered_count',
      help: 'Number of active registered workers in the system',
      labelNames: ['tenant'],
    }),
  ],
  exports: [PrometheusModule],
})
export class MetricsModule {}
