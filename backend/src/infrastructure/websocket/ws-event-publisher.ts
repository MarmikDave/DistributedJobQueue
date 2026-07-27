import { Injectable, Logger } from '@nestjs/common';
import { AppGateway } from './gateway';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class WsEventPublisher {
  private readonly logger = new Logger(WsEventPublisher.name);

  constructor(
    private readonly gateway: AppGateway,
    private readonly redisService: RedisService,
  ) {}

  async emit(tenantId: string, eventName: string, payload: any): Promise<void> {
    const roomName = `tenant:${tenantId}`;

    // 1. Broadcast to currently connected room clients
    if (this.gateway.server) {
      this.gateway.server.to(roomName).emit(eventName, payload);
    } else {
      this.logger.warn('WebSocket server is not initialized yet in Gateway');
    }

    // 2. Buffer in Redis for offline/reconnecting clients
    try {
      const redis = this.redisService.getClient();
      const bufferKey = `ws-buffer:${tenantId}`;

      const serializedEvent = JSON.stringify({
        event: eventName,
        payload,
        timestamp: Date.now(),
      });

      // Push and trim to 100 entries max
      await redis.lpush(bufferKey, serializedEvent);
      await redis.ltrim(bufferKey, 0, 99);
      // Expire after 120 seconds
      await redis.expire(bufferKey, 120);
    } catch (err: any) {
      const msg: string = err?.message ?? '';
      const isExpected =
        msg.includes('Connection is closed') ||
        msg.includes('Pool is closed') ||
        msg.includes('Connection is not established') ||
        msg.includes("Can't add new command when connection is in closed state");
      if (isExpected) {
        this.logger.warn(`WS buffer skipped (connection closing): ${msg}`);
      } else {
        this.logger.error(
          `Failed to buffer WS event in Redis: ${msg}`,
          err.stack,
        );
      }
    }
  }
}
