import {
  Entity,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Tenant } from './tenant.entity';

@Entity('audit_logs')
@Index('idx_tenant_time', ['tenantId', 'createdAt'])
@Index('idx_resource', ['resourceType', 'resourceId'])
export class AuditLog {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Column('char', { name: 'tenant_id', length: 36 })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column('char', { name: 'actor_id', length: 36 })
  actorId: string;

  @Column('varchar', { name: 'actor_email', length: 255 })
  actorEmail: string;

  @Column('varchar', { length: 100 })
  action: string;

  @Column('varchar', { name: 'resource_type', length: 50 })
  resourceType: string;

  @Column('char', { name: 'resource_id', length: 36 })
  resourceId: string;

  @Column('json', { name: 'before_state', nullable: true })
  beforeState: any | null;

  @Column('json', { name: 'after_state', nullable: true })
  afterState: any | null;

  @Column('varchar', { name: 'ip_address', length: 45, nullable: true })
  ipAddress: string | null;

  @Column('varchar', { name: 'user_agent', length: 500, nullable: true })
  userAgent: string | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  createdAt: Date;
}
