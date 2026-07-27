import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Body,
  HttpCode,
  UseGuards,
} from '@nestjs/common';
import { Audit } from '../../infrastructure/auth/audit.decorator';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  RegisterWorkerDto,
  HeartbeatDto,
  DeregisterDto,
} from './dto/workers.dto';
import { RegisterWorkerCommand } from './commands/register-worker.command';
import { HeartbeatWorkerCommand } from './commands/heartbeat-worker.command';
import { ListWorkersQuery } from './queries/list-workers.query';
import { PauseWorkerCommand } from './commands/pause-worker.command';
import { ResumeWorkerCommand } from './commands/resume-worker.command';
import { DeregisterWorkerCommand } from './commands/deregister-worker.command';
import { JwtAuthGuard } from '../../infrastructure/auth/jwt-auth.guard';
import {
  RbacGuard,
  Permissions,
  Permission,
} from '../../infrastructure/auth/rbac.guard';
import { TenantId } from '../../infrastructure/auth/decorators';

@Controller('api/v1/workers')
@UseGuards(JwtAuthGuard, RbacGuard)
export class WorkersController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  // POST /api/v1/workers/register
  @Post('register')
  @HttpCode(201)
  async register(@TenantId() tenantId: string, @Body() dto: RegisterWorkerDto) {
    return this.commandBus.execute(
      new RegisterWorkerCommand(
        tenantId,
        dto.workerId,
        dto.hostname,
        dto.queueNames,
        dto.maxConcurrency,
        dto.version,
      ),
    );
  }

  // POST /api/v1/workers/:id/heartbeat
  @Post(':id/heartbeat')
  @HttpCode(204)
  async heartbeat(
    @Param('id') workerId: string,
    @TenantId() tenantId: string,
    @Body() dto: HeartbeatDto,
  ) {
    await this.commandBus.execute(
      new HeartbeatWorkerCommand(tenantId, workerId, dto.activeJobs),
    );
  }

  // GET /api/v1/workers
  @Get()
  @Permissions(Permission.VIEW_JOBS_METRICS)
  async listWorkers(@TenantId() tenantId: string) {
    return this.queryBus.execute(new ListWorkersQuery(tenantId));
  }

  // POST /api/v1/workers/:id/pause
  @Post(':id/pause')
  @Permissions(Permission.MANAGE_USERS)
  @Audit('PAUSE_WORKER', 'WORKER')
  async pauseWorker(
    @Param('id') workerId: string,
    @TenantId() tenantId: string,
  ) {
    await this.commandBus.execute(new PauseWorkerCommand(tenantId, workerId));
  }

  // POST /api/v1/workers/:id/resume
  @Post(':id/resume')
  @Permissions(Permission.MANAGE_USERS)
  @Audit('RESUME_WORKER', 'WORKER')
  async resumeWorker(
    @Param('id') workerId: string,
    @TenantId() tenantId: string,
  ) {
    await this.commandBus.execute(new ResumeWorkerCommand(tenantId, workerId));
  }

  // DELETE /api/v1/workers/:id
  @Delete(':id')
  @HttpCode(204)
  async deregister(
    @Param('id') workerId: string,
    @TenantId() tenantId: string,
    @Body() dto: DeregisterDto,
  ) {
    await this.commandBus.execute(
      new DeregisterWorkerCommand(tenantId, workerId),
    );
  }
}
