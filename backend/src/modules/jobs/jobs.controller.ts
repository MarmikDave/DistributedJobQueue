import {
  Controller,
  Get,
  Delete,
  Param,
  HttpCode,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Audit } from '../../infrastructure/auth/audit.decorator';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { GetJobByIdQuery } from './queries/get-job-by-id.query';
import { CancelJobCommand } from './commands/cancel-job.command';
import { JwtAuthGuard } from '../../infrastructure/auth/jwt-auth.guard';
import {
  RbacGuard,
  Permissions,
  Permission,
} from '../../infrastructure/auth/rbac.guard';
import { TenantId, CurrentUser } from '../../infrastructure/auth/decorators';

@Controller('api/v1/jobs')
@UseGuards(JwtAuthGuard, RbacGuard)
export class JobsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  // GET /api/v1/jobs/:jobId
  @Get(':jobId')
  @Permissions(Permission.VIEW_JOBS_METRICS)
  async getJob(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @TenantId() tenantId: string,
  ) {
    return this.queryBus.execute(new GetJobByIdQuery(tenantId, jobId));
  }

  // DELETE /api/v1/jobs/:jobId
  @Delete(':jobId')
  @HttpCode(200)
  @Permissions(Permission.CANCEL_JOB)
  @Audit('CANCEL_JOB', 'JOB')
  async cancelJob(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @TenantId() tenantId: string,
    @CurrentUser() user: any,
  ) {
    return this.commandBus.execute(
      new CancelJobCommand(tenantId, jobId, user.id),
    );
  }
}
