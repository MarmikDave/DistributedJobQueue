import { Controller, Post, UseGuards, HttpCode, Req } from '@nestjs/common';
import { Audit } from '../../infrastructure/auth/audit.decorator';
import { CommandBus } from '@nestjs/cqrs';
import { JwtAuthGuard } from '../../infrastructure/auth/jwt-auth.guard';
import {
  RbacGuard,
  Permissions,
  Permission,
} from '../../infrastructure/auth/rbac.guard';
import { TenantId } from '../../infrastructure/auth/decorators';
import { RotateTenantKeyCommand } from './commands/rotate-tenant-key.command';

@Controller('api/v1/tenants')
@UseGuards(JwtAuthGuard, RbacGuard)
export class TenantsController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post('rotate-key')
  @HttpCode(200)
  @Permissions(Permission.MODIFY_TENANT_SETTINGS)
  @Audit('ROTATE_TENANT_KEY', 'TENANT')
  async rotateKey(@TenantId() tenantId: string, @Req() req: any) {
    const actorId = req.user.id;
    return this.commandBus.execute(
      new RotateTenantKeyCommand(tenantId, actorId),
    );
  }
}
