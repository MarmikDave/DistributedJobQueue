import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppGateway } from './gateway';
import { WsEventPublisher } from './ws-event-publisher';
import { MetricsTickScheduler } from './metrics-tick.scheduler';
import { Tenant } from '../database/entities/tenant.entity';
import { Queue } from '../database/entities/queue.entity';
import { AuthModule } from '../../modules/auth/auth.module';
import { RedisModule } from '../redis/redis.module';
import {
  JobEnqueuedEventHandler,
  JobStartedEventHandler,
  JobCompletedEventHandler,
  JobFailedEventHandler,
  JobMovedToDLQEventHandler,
  JobRequeuedFromDLQEventHandler,
  QueueCreatedEventHandler,
  QueuePausedEventHandler,
  QueueResumedEventHandler,
  QueueDeletedEventHandler,
  WorkerHeartbeatEventHandler,
  WorkerStaleEventHandler,
  QueueDepthUpdateEventHandler,
} from './handlers/websocket-event.handlers';

@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([Tenant, Queue]),
    AuthModule,
    RedisModule,
  ],
  providers: [
    AppGateway,
    WsEventPublisher,
    MetricsTickScheduler,
    JobEnqueuedEventHandler,
    JobStartedEventHandler,
    JobCompletedEventHandler,
    JobFailedEventHandler,
    JobMovedToDLQEventHandler,
    JobRequeuedFromDLQEventHandler,
    QueueCreatedEventHandler,
    QueuePausedEventHandler,
    QueueResumedEventHandler,
    QueueDeletedEventHandler,
    WorkerHeartbeatEventHandler,
    WorkerStaleEventHandler,
    QueueDepthUpdateEventHandler,
  ],
  exports: [AppGateway, WsEventPublisher],
})
export class WebSocketModule {}
