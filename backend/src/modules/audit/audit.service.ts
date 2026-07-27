import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Repository,
  FindOptionsWhere,
  Between,
  MoreThanOrEqual,
  LessThanOrEqual,
} from 'typeorm';
import { AuditLog } from '../../infrastructure/database/entities/audit-log.entity';
import { AuditLogQueryDto } from './dto/audit-log-query.dto';

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepo: Repository<AuditLog>,
  ) {}

  async findAll(
    tenantId: string,
    dto: AuditLogQueryDto,
  ): Promise<{ data: AuditLog[]; total: number; skip: number; take: number }> {
    const {
      resourceType,
      resourceId,
      action,
      actorId,
      from,
      to,
      skip = 0,
      take = 50,
    } = dto;

    const where: FindOptionsWhere<AuditLog> = { tenantId };

    if (resourceType) where.resourceType = resourceType;
    if (resourceId) where.resourceId = resourceId;
    if (action) where.action = action;
    if (actorId) where.actorId = actorId;

    if (from && to) {
      where.createdAt = Between(new Date(from), new Date(to));
    } else if (from) {
      where.createdAt = MoreThanOrEqual(new Date(from));
    } else if (to) {
      where.createdAt = LessThanOrEqual(new Date(to));
    }

    const [data, total] = await this.auditLogRepo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip,
      take,
    });

    return { data, total, skip, take };
  }

  async create(entry: Partial<AuditLog>): Promise<AuditLog> {
    const log = this.auditLogRepo.create(entry);
    return this.auditLogRepo.save(log);
  }
}
