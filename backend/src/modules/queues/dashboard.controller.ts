import {
  Controller,
  Get,
  Query,
  UseGuards,
  ParseIntPipe,
} from '@nestjs/common';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { JwtAuthGuard } from '../../infrastructure/auth/jwt-auth.guard';
import { TenantId } from '../../infrastructure/auth/decorators';

@Controller('api/v1/dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(private readonly redisService: RedisService) {}

  @Get('events')
  async getMissedEvents(
    @TenantId() tenantId: string,
    @Query('since', ParseIntPipe) sinceTimestamp: number,
  ): Promise<any[]> {
    const redis = this.redisService.getClient();
    const bufferKey = `ws-buffer:${tenantId}`;

    // Read all buffered events from Redis list
    const bufferedEvents = await redis.lrange(bufferKey, 0, -1);

    // Filter events newer than 'since' timestamp
    return bufferedEvents
      .map((e) => {
        try {
          return JSON.parse(e);
        } catch {
          return null;
        }
      })
      .filter((e) => e && e.timestamp > sinceTimestamp)
      .reverse(); // Oldest first
  }
}
