import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { CqrsModule } from '@nestjs/cqrs';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { DatabaseModule } from './infrastructure/database/database.module';
import { RedisModule } from './infrastructure/redis/redis.module';
import { QueuesModule } from './modules/queues/queues.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { WorkersModule } from './modules/workers/workers.module';
import { AuthModule } from './modules/auth/auth.module';
import { WebSocketModule } from './infrastructure/websocket/websocket.module';
import { AuditModule } from './modules/audit/audit.module';
import { MetricsModule } from './modules/metrics/metrics.module';
import { HealthModule } from './modules/health/health.module';
import { UsersModule } from './modules/users/users.module';
import { TenantsModule } from './modules/tenants/tenants.module';
import { TenantContextInterceptor } from './infrastructure/auth/tenant-context.interceptor';
import { EncryptionModule } from './infrastructure/auth/encryption.module';

import { AuditInterceptor } from './infrastructure/auth/audit.interceptor';

@Module({
  imports: [
    CqrsModule,
    DatabaseModule,
    RedisModule,
    QueuesModule,
    JobsModule,
    WorkersModule,
    AuthModule,
    WebSocketModule,
    AuditModule,
    MetricsModule,
    EncryptionModule,
    HealthModule,
    UsersModule,
    TenantsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_INTERCEPTOR,
      useClass: TenantContextInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditInterceptor,
    },
  ],
})
export class AppModule {}
