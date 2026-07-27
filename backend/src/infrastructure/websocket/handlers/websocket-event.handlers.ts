import { EventsHandler, IEventHandler } from '@nestjs/cqrs';
import { WsEventPublisher } from '../ws-event-publisher';
import { RedisService } from '../../redis/redis.service';
import {
  JobEnqueuedEvent,
  JobStartedEvent,
  JobCompletedEvent,
  JobFailedEvent,
  JobMovedToDLQEvent,
  JobRequeuedFromDLQEvent,
} from '../../../modules/jobs/events/job-events';
import { QueueCreatedEvent } from '../../../modules/queues/events/queue-created.event';
import {
  QueuePausedEvent,
  QueueResumedEvent,
  QueueDeletedEvent,
  QueueDepthUpdateEvent,
} from '../../../modules/queues/events/queue-events';
import {
  WorkerHeartbeatEvent,
  WorkerStaleEvent,
} from '../../../modules/workers/events/worker-events';

@EventsHandler(JobEnqueuedEvent)
export class JobEnqueuedEventHandler implements IEventHandler<JobEnqueuedEvent> {
  constructor(private readonly wsPublisher: WsEventPublisher) {}
  async handle(event: JobEnqueuedEvent) {
    await this.wsPublisher.emit(event.tenantId, 'job.enqueued', {
      jobId: event.jobId,
      queueId: event.queueId,
      priority: event.priority,
      status: event.status,
    });
  }
}

@EventsHandler(JobStartedEvent)
export class JobStartedEventHandler implements IEventHandler<JobStartedEvent> {
  constructor(private readonly wsPublisher: WsEventPublisher) {}
  async handle(event: JobStartedEvent) {
    await this.wsPublisher.emit(event.tenantId, 'job.started', {
      jobId: event.jobId,
      workerId: event.workerId,
      startedAt: new Date().toISOString(),
    });
  }
}

@EventsHandler(JobCompletedEvent)
export class JobCompletedEventHandler implements IEventHandler<JobCompletedEvent> {
  constructor(
    private readonly wsPublisher: WsEventPublisher,
    private readonly redisService: RedisService,
  ) {}
  async handle(event: JobCompletedEvent) {
    try {
      const redis = this.redisService.getClient();
      await redis.incr(`metrics:${event.tenantId}:completed`);
    } catch (err) {}

    await this.wsPublisher.emit(event.tenantId, 'job.completed', {
      jobId: event.jobId,
      completedAt: new Date().toISOString(),
      durationMs: event.durationMs,
    });
  }
}

@EventsHandler(JobFailedEvent)
export class JobFailedEventHandler implements IEventHandler<JobFailedEvent> {
  constructor(
    private readonly wsPublisher: WsEventPublisher,
    private readonly redisService: RedisService,
  ) {}
  async handle(event: JobFailedEvent) {
    try {
      const redis = this.redisService.getClient();
      await redis.incr(`metrics:${event.tenantId}:failed`);
    } catch (err) {}

    await this.wsPublisher.emit(event.tenantId, 'job.failed', {
      jobId: event.jobId,
      error: event.error,
    });
  }
}

@EventsHandler(JobMovedToDLQEvent)
export class JobMovedToDLQEventHandler implements IEventHandler<JobMovedToDLQEvent> {
  constructor(private readonly wsPublisher: WsEventPublisher) {}
  async handle(event: JobMovedToDLQEvent) {
    await this.wsPublisher.emit(event.tenantId, 'job.dlq', {
      jobId: event.jobId,
      queueName: event.queueName,
    });
  }
}

@EventsHandler(JobRequeuedFromDLQEvent)
export class JobRequeuedFromDLQEventHandler implements IEventHandler<JobRequeuedFromDLQEvent> {
  constructor(private readonly wsPublisher: WsEventPublisher) {}
  async handle(event: JobRequeuedFromDLQEvent) {
    await this.wsPublisher.emit(event.tenantId, 'job.enqueued', {
      jobId: event.jobId,
      status: 'QUEUED',
    });
  }
}

@EventsHandler(QueueCreatedEvent)
export class QueueCreatedEventHandler implements IEventHandler<QueueCreatedEvent> {
  constructor(private readonly wsPublisher: WsEventPublisher) {}
  async handle(event: QueueCreatedEvent) {
    await this.wsPublisher.emit(event.tenantId, 'queue.created', {
      queueId: event.queueId,
      name: event.name,
    });
  }
}

@EventsHandler(QueuePausedEvent)
export class QueuePausedEventHandler implements IEventHandler<QueuePausedEvent> {
  constructor(private readonly wsPublisher: WsEventPublisher) {}
  async handle(event: QueuePausedEvent) {
    await this.wsPublisher.emit(event.tenantId, 'queue.paused', {
      queueId: event.queueId,
      pausedBy: event.pausedBy,
    });
  }
}

@EventsHandler(QueueResumedEvent)
export class QueueResumedEventHandler implements IEventHandler<QueueResumedEvent> {
  constructor(private readonly wsPublisher: WsEventPublisher) {}
  async handle(event: QueueResumedEvent) {
    await this.wsPublisher.emit(event.tenantId, 'queue.resumed', {
      queueId: event.queueId,
    });
  }
}

@EventsHandler(QueueDeletedEvent)
export class QueueDeletedEventHandler implements IEventHandler<QueueDeletedEvent> {
  constructor(private readonly wsPublisher: WsEventPublisher) {}
  async handle(event: QueueDeletedEvent) {
    await this.wsPublisher.emit(event.tenantId, 'queue.deleted', {
      queueId: event.queueId,
    });
  }
}

@EventsHandler(WorkerHeartbeatEvent)
export class WorkerHeartbeatEventHandler implements IEventHandler<WorkerHeartbeatEvent> {
  constructor(private readonly wsPublisher: WsEventPublisher) {}
  async handle(event: WorkerHeartbeatEvent) {
    await this.wsPublisher.emit(event.tenantId, 'worker.heartbeat', {
      workerId: event.workerId,
      activeJobs: event.activeJobs,
      lastSeen: new Date().toISOString(),
    });
  }
}

@EventsHandler(WorkerStaleEvent)
export class WorkerStaleEventHandler implements IEventHandler<WorkerStaleEvent> {
  constructor(private readonly wsPublisher: WsEventPublisher) {}
  async handle(event: WorkerStaleEvent) {
    await this.wsPublisher.emit(event.tenantId, 'worker.stale', {
      workerId: event.workerId,
      staleAt: new Date().toISOString(),
    });
  }
}

@EventsHandler(QueueDepthUpdateEvent)
export class QueueDepthUpdateEventHandler implements IEventHandler<QueueDepthUpdateEvent> {
  constructor(private readonly wsPublisher: WsEventPublisher) {}
  async handle(event: QueueDepthUpdateEvent) {
    await this.wsPublisher.emit(event.tenantId, 'queue.depthUpdate', {
      queueId: event.queueId,
      queueName: event.queueName,
      depth: event.depth,
      updatedAt: new Date().toISOString(),
    });
  }
}
