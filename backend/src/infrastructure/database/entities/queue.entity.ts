import {
  Entity,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
  Index,
} from 'typeorm';
import { Tenant } from './tenant.entity';

@Entity('queues')
@Unique('uq_queue_tenant_name', ['tenantId', 'name'])
export class Queue {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Index('idx_tenant')
  @Column('char', { name: 'tenant_id', length: 36 })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column('varchar', { length: 100 })
  name: string;

  @Column('int', { name: 'max_concurrency', default: 5 })
  maxConcurrency: number;

  @Column('tinyint', { name: 'default_priority', default: 5 })
  defaultPriority: number;

  @Column('tinyint', { name: 'max_retries', default: 3 })
  maxRetries: number;

  @Column('enum', {
    name: 'backoff_type',
    enum: ['fixed', 'linear', 'exponential'],
    default: 'exponential',
  })
  backoffType: 'fixed' | 'linear' | 'exponential';

  @Column('int', { name: 'backoff_base_ms', default: 1000 })
  backoffBaseMs: number;

  @Column('int', { name: 'backoff_max_ms', default: 60000 })
  backoffMaxMs: number;

  @Column('int', { name: 'rate_limit_rpm', nullable: true })
  rateLimitRpm: number | null;

  @Column('int', { name: 'max_depth', nullable: true })
  maxDepth: number | null;

  @Column('boolean', { default: false })
  paused: boolean;

  @Column('datetime', { name: 'deleted_at', precision: 3, nullable: true })
  deletedAt: Date | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
    onUpdate: 'CURRENT_TIMESTAMP(3)',
  })
  updatedAt: Date;
}
