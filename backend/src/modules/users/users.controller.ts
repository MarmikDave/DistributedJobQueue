import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
} from '@nestjs/common';
import { Audit } from '../../infrastructure/auth/audit.decorator';
import { UsersService } from './users.service';
import { CreateUserDto, UpdateUserDto } from './dto/users.dto';
import { JwtAuthGuard } from '../../infrastructure/auth/jwt-auth.guard';
import {
  RbacGuard,
  Permissions,
  Permission,
} from '../../infrastructure/auth/rbac.guard';
import { TenantId } from '../../infrastructure/auth/decorators';

@Controller('api/v1/users')
@UseGuards(JwtAuthGuard, RbacGuard)
@Permissions(Permission.MANAGE_USERS)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  async findAll(@TenantId() tenantId: string) {
    const users = await this.usersService.findAll(tenantId);
    // Sanitize passwords out of response
    return users.map((u) => {
      const { passwordHash, ...rest } = u;
      return rest;
    });
  }

  @Post()
  @HttpCode(201)
  @Audit('CREATE_USER', 'USER')
  async create(@TenantId() tenantId: string, @Body() dto: CreateUserDto) {
    const user = await this.usersService.create(tenantId, dto);
    const { passwordHash, ...rest } = user;
    return rest;
  }

  @Patch(':id')
  @Audit('UPDATE_USER', 'USER')
  async update(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
  ) {
    const user = await this.usersService.update(tenantId, id, dto);
    const { passwordHash, ...rest } = user;
    return rest;
  }

  @Delete(':id')
  @HttpCode(204)
  @Audit('DELETE_USER', 'USER')
  async remove(@TenantId() tenantId: string, @Param('id') id: string) {
    await this.usersService.remove(tenantId, id);
  }
}
