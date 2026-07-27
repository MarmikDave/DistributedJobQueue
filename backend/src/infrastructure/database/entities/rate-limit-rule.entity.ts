import {
  Entity,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Tenant } from './tenant.entity';
import { Queue } from './queue.entity';

@Entity('rate_limit_rules')
export class RateLimitRule {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Column('char', { name: 'tenant_id', length: 36 })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column('char', { name: 'queue_id', length: 36, nullable: true })
  queueId: string | null;

  @ManyToOne(() => Queue, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'queue_id' })
  queue: Queue | null;

  @Column('int', { name: 'limit_count' })
  limitCount: number;

  @Column('int', { name: 'window_ms' })
  windowMs: number;

  @CreateDateColumn({
    name: 'created_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  createdAt: Date;
}
