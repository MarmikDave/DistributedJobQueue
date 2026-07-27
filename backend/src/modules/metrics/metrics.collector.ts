import { Injectable } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';
import { InjectMetric } from '@willsoto/nestjs-prometheus';
import { Counter, Gauge, Histogram } from 'prom-client';
import {
  JobEnqueuedEvent,
  JobStartedEvent,
  JobCompletedEvent,
  JobFailedEvent,
  JobMovedToDLQEvent,
  JobRequeuedFromDLQEvent,
  DLQJobDeletedEvent,
} from '../jobs/events/job-events';
import {
  WorkerHeartbeatEvent,
  WorkerStaleEvent,
} from '../workers/events/worker-events';

@Injectable()
@EventsHandler(
  JobEnqueuedEvent,
  JobStartedEvent,
  JobCompletedEvent,
  JobFailedEvent,
  JobMovedToDLQEvent,
  JobRequeuedFromDLQEvent,
  DLQJobDeletedEvent,
  WorkerHeartbeatEvent,
  WorkerStaleEvent,
)
export class MetricsCollector implements IEventHandler<any> {
  constructor(
    @InjectMetric('job_queue_depth')
    private readonly queueDepth: Gauge<string>,

    @InjectMetric('jobs_processed_total')
    private readonly jobsProcessed: Counter<string>,

    @InjectMetric('job_processing_duration_ms')
    private readonly processingDuration: Histogram<string>,

    @InjectMetric('worker_active_jobs')
    private readonly workerActiveJobs: Gauge<string>,

    @InjectMetric('dlq_depth')
    private readonly dlqDepth: Gauge<string>,

    @InjectMetric('redis_stream_length')
    private readonly streamLength: Gauge<string>,

    @InjectMetric('job_end_to_end_latency_ms')
    private readonly endToEndLatency: Histogram<string>,
  ) {}

  handle(event: any): void {
    const name = event.constructor.name;

    switch (name) {
      case 'JobEnqueuedEvent': {
        const e = event as JobEnqueuedEvent;
        // Only count immediately-queued jobs (not delayed)
        if (e.status === 'QUEUED') {
          this.queueDepth.inc({
            tenant: e.tenantId,
            queue: e.queueName,
            tier: e.tier,
          });
        }
        break;
      }

      case 'JobStartedEvent': {
        const e = event as JobStartedEvent;
        this.queueDepth.dec({
          tenant: e.tenantId,
          queue: e.queueName,
          tier: e.tier,
        });
        this.workerActiveJobs.set(
          { tenant: e.tenantId, worker_id: e.workerId, queue: e.queueName },
          e.activeJobs,
        );
        break;
      }

      case 'JobCompletedEvent': {
        const e = event as JobCompletedEvent;
        this.jobsProcessed.inc({
          tenant: e.tenantId,
          queue: e.queueName,
          status: 'completed',
        });
        this.processingDuration.observe(
          { tenant: e.tenantId, queue: e.queueName },
          e.durationMs,
        );
        this.workerActiveJobs.set(
          { tenant: e.tenantId, worker_id: e.workerId, queue: e.queueName },
          e.activeJobs,
        );
        // End-to-end latency: time from enqueue to completion
        if (e.enqueuedAt > 0) {
          const latencyMs = Date.now() - e.enqueuedAt;
          this.endToEndLatency.observe(
            { tenant: e.tenantId, queue: e.queueName },
            latencyMs,
          );
        }
        break;
      }

      case 'JobFailedEvent': {
        const e = event as JobFailedEvent;
        this.jobsProcessed.inc({
          tenant: e.tenantId,
          queue: e.queueName,
          status: 'failed',
        });
        this.workerActiveJobs.set(
          { tenant: e.tenantId, worker_id: e.workerId, queue: e.queueName },
          e.activeJobs,
        );
        break;
      }

      case 'JobMovedToDLQEvent': {
        const e = event as JobMovedToDLQEvent;
        this.dlqDepth.inc({ tenant: e.tenantId, queue: e.queueName });
        break;
      }

      case 'JobRequeuedFromDLQEvent': {
        const e = event as JobRequeuedFromDLQEvent;
        this.dlqDepth.dec({ tenant: e.tenantId, queue: e.queueName });
        break;
      }

      case 'DLQJobDeletedEvent': {
        const e = event as DLQJobDeletedEvent;
        this.dlqDepth.dec({ tenant: e.tenantId, queue: e.queueName });
        break;
      }

      case 'WorkerHeartbeatEvent': {
        const e = event as WorkerHeartbeatEvent;
        // A worker may serve multiple queues — update gauge for each
        const queues = e.queueNames ?? [];
        queues.forEach((queueName) => {
          this.workerActiveJobs.set(
            { tenant: e.tenantId, worker_id: e.workerId, queue: queueName },
            e.activeJobs,
          );
        });
        break;
      }

      case 'WorkerStaleEvent': {
        const e = event as WorkerStaleEvent;
        const queues = e.queueNames ?? [];
        queues.forEach((queueName) => {
          this.workerActiveJobs.set(
            { tenant: e.tenantId, worker_id: e.workerId, queue: queueName },
            0,
          );
        });
        break;
      }

      default:
        break;
    }
  }
}
