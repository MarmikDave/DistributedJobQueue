import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Worker } from '../../infrastructure/database/entities/worker.entity';
import { Tenant } from '../../infrastructure/database/entities/tenant.entity';
import { RegisterWorkerCommandHandler } from './handlers/register-worker.handler';
import { HeartbeatWorkerCommandHandler } from './handlers/heartbeat-worker.handler';
import { DeregisterWorkerCommandHandler } from './handlers/deregister-worker.handler';
import { PauseWorkerHandler } from './handlers/pause-worker.handler';
import { ResumeWorkerHandler } from './handlers/resume-worker.handler';
import { ListWorkersHandler } from './handlers/list-workers.handler';
import { WorkersController } from './workers.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [CqrsModule, TypeOrmModule.forFeature([Worker, Tenant]), AuthModule],
  controllers: [WorkersController],
  providers: [
    RegisterWorkerCommandHandler,
    HeartbeatWorkerCommandHandler,
    DeregisterWorkerCommandHandler,
    PauseWorkerHandler,
    ResumeWorkerHandler,
    ListWorkersHandler,
  ],
})
export class WorkersModule {}
