import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { CommandBus } from '@nestjs/cqrs';
import { Logger } from '@nestjs/common';
import { getOrGenerateKeys } from '../auth/keys.util';
import { RedisService } from '../redis/redis.service';
import { PauseQueueCommand } from '../../modules/queues/commands/pause-queue.command';
import { ResumeQueueCommand } from '../../modules/queues/commands/resume-queue.command';

@WebSocketGateway({
  cors: {
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
  },
  namespace: '/',
})
export class AppGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(AppGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly commandBus: CommandBus,
    private readonly redisService: RedisService,
  ) {}

  async handleConnection(socket: Socket): Promise<void> {
    try {
      const token =
        socket.handshake.auth?.token || socket.handshake.query?.token;
      if (!token) {
        throw new Error('No token provided in handshake');
      }

      const keys = getOrGenerateKeys();
      const payload = await this.jwtService.verifyAsync<any>(token, {
        algorithms: ['RS256'],
        publicKey: keys.publicKey,
      });

      // Verify if token is blacklisted
      const redis = this.redisService.getClient();
      const blacklisted = await redis.get(`jwt-blacklist:${payload.jti}`);
      if (blacklisted) {
        throw new Error('Token has been revoked');
      }

      // Store context on the socket instance
      (socket as any).tenantId = payload.tenantId;
      (socket as any).userId = payload.sub;
      (socket as any).role = payload.role;

      // Join tenant-specific room
      const roomName = `tenant:${payload.tenantId}`;
      await socket.join(roomName);

      socket.emit('joined', {
        tenantId: payload.tenantId,
        userId: payload.sub,
      });

      this.logger.log(
        `Socket ${socket.id} authenticated and joined room ${roomName} for user ${payload.sub}`,
      );
    } catch (err: any) {
      this.logger.warn(
        `Auth failed for socket connection ${socket.id}: ${err.message}`,
      );
      socket.emit('error', {
        code: 'AUTH_FAILED',
        message: 'Invalid or expired token',
      });
      socket.disconnect(true);
    }
  }

  handleDisconnect(socket: Socket): void {
    this.logger.debug(`Socket disconnected: ${socket.id}`);
  }

  @SubscribeMessage('pause_queue')
  async handlePauseQueue(
    socket: Socket,
    data: { queueId: string },
  ): Promise<void> {
    const tenantId = (socket as any).tenantId;
    const role = (socket as any).role;
    const userId = (socket as any).userId;

    if (!tenantId || !userId) {
      socket.emit('error', {
        code: 'UNAUTHORIZED',
        message: 'Not authenticated',
      });
      return;
    }

    if (!['OWNER', 'ADMIN', 'DEVELOPER'].includes(role)) {
      socket.emit('error', {
        code: 'FORBIDDEN',
        message: 'Insufficient permissions',
      });
      return;
    }

    try {
      await this.commandBus.execute(
        new PauseQueueCommand(tenantId, data.queueId, userId),
      );
      // Re-emit confirm
      socket.emit('queue.paused', { queueId: data.queueId, pausedBy: userId });
    } catch (err: any) {
      socket.emit('error', { code: 'COMMAND_FAILED', message: err.message });
    }
  }

  @SubscribeMessage('resume_queue')
  async handleResumeQueue(
    socket: Socket,
    data: { queueId: string },
  ): Promise<void> {
    const tenantId = (socket as any).tenantId;
    const role = (socket as any).role;
    const userId = (socket as any).userId;

    if (!tenantId || !userId) {
      socket.emit('error', {
        code: 'UNAUTHORIZED',
        message: 'Not authenticated',
      });
      return;
    }

    if (!['OWNER', 'ADMIN', 'DEVELOPER'].includes(role)) {
      socket.emit('error', {
        code: 'FORBIDDEN',
        message: 'Insufficient permissions',
      });
      return;
    }

    try {
      await this.commandBus.execute(
        new ResumeQueueCommand(tenantId, data.queueId),
      );
      socket.emit('queue.resumed', { queueId: data.queueId });
    } catch (err: any) {
      socket.emit('error', { code: 'COMMAND_FAILED', message: err.message });
    }
  }
}
