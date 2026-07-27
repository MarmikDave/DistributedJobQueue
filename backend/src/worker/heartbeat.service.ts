import { Injectable, Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { HeartbeatWorkerCommand } from '../modules/workers/commands/heartbeat-worker.command';

@Injectable()
export class HeartbeatService {
  private readonly logger = new Logger(HeartbeatService.name);
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(private readonly commandBus: CommandBus) {}

  startHeartbeat(
    workerId: string,
    getTenantIds: () => Promise<string[]>,
    getActiveJobsCount: () => number,
  ): void {
    const intervalMs = parseInt(
      process.env.WORKER_HEARTBEAT_INTERVAL_MS || '5000',
      10,
    );

    this.logger.log(
      `Starting heartbeat timer for worker ${workerId} (every ${intervalMs}ms)`,
    );

    this.heartbeatTimer = setInterval(async () => {
      try {
        const tenantIds = await getTenantIds();
        const activeJobsCount = getActiveJobsCount();
        for (const tId of tenantIds) {
          try {
            await this.commandBus.execute(
              new HeartbeatWorkerCommand(tId, workerId, activeJobsCount),
            );
          } catch (err: any) {
            this.logger.warn(
              `Heartbeat failed for worker ${workerId} on tenant ${tId}: ${err.message}`,
            );
          }
        }
      } catch (err: any) {
        this.logger.warn(
          `Heartbeat resolution failed for worker ${workerId}: ${err.message}`,
        );
      }
    }, intervalMs);
  }

  stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      this.logger.log('Stopping heartbeat timer');
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
}
