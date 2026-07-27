import { Controller, Get, Query, UseGuards, Req } from '@nestjs/common';
import { AuditService } from './audit.service';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';
import { JwtAuthGuard } from '../../infrastructure/auth/jwt-auth.guard';
import {
  RbacGuard,
  Permissions,
  Permission,
} from '../../infrastructure/auth/rbac.guard';

@Controller('api/v1/audit-logs')
@UseGuards(JwtAuthGuard, RbacGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @Permissions(Permission.VIEW_AUDIT_LOGS)
  async findAll(@Req() req: any, @Query() query: AuditLogQueryDto) {
    const tenantId: string = req.user.tenantId;
    return this.auditService.findAll(tenantId, query);
  }
}
