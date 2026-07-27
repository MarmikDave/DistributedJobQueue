import { Controller, Get } from '@nestjs/common';
import {
  HealthCheckService,
  TypeOrmHealthIndicator,
  HealthCheck,
} from '@nestjs/terminus';
import { RedisService } from '../../infrastructure/redis/redis.service';

@Controller('health')
export class HealthController {
  constructor(
    private health: HealthCheckService,
    private db: TypeOrmHealthIndicator,
    private redisService: RedisService,
  ) {}

  @Get()
  @HealthCheck()
  async check() {
    return this.health.check([
      () => this.db.pingCheck('database'),
      async () => {
        try {
          const client = this.redisService.getClient();
          const ping = await client.ping();
          return {
            redis: {
              status: ping === 'PONG' ? 'up' : 'down',
            },
          };
        } catch (err: any) {
          return {
            redis: {
              status: 'down',
              message: err.message,
            },
          };
        }
      },
    ]);
  }
}
