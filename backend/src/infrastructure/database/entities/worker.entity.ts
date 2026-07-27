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

export enum WorkerStatus {
  ACTIVE = 'ACTIVE',
  PAUSED = 'PAUSED',
  STALE = 'STALE',
  OFFLINE = 'OFFLINE',
}

@Entity('workers')
@Index('idx_tenant_status', ['tenantId', 'status'])
export class Worker {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Column('char', { name: 'tenant_id', length: 36 })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column('varchar', { length: 255 })
  hostname: string;

  @Column('json', { name: 'queue_names' })
  queueNames: string[];

  @Column('int', { name: 'max_concurrency', default: 5 })
  maxConcurrency: number;

  @Column('varchar', { length: 50, nullable: true })
  version: string | null;

  @Column('enum', {
    enum: WorkerStatus,
    default: WorkerStatus.ACTIVE,
  })
  status: WorkerStatus;

  @CreateDateColumn({
    name: 'registered_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  registeredAt: Date;

  @Column('datetime', {
    name: 'last_heartbeat',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  lastHeartbeat: Date;
}
