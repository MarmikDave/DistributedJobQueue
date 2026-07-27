import {
  Entity,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  VersionColumn,
  Index,
} from 'typeorm';
import { Tenant } from './tenant.entity';
import { Queue } from './queue.entity';

export enum JobStatus {
  QUEUED = 'QUEUED',
  DELAYED = 'DELAYED',
  RESERVED = 'RESERVED',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  RETRY_SCHEDULED = 'RETRY_SCHEDULED',
  DEAD_LETTER = 'DEAD_LETTER',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
}

@Entity('jobs')
@Index('idx_tenant_queue_status', ['tenantId', 'queueId', 'status'])
@Index('idx_tenant_status', ['tenantId', 'status'])
@Index('idx_execute_at', ['executeAt'])
@Index('idx_idempotency', ['tenantId', 'idempotencyKey'])
export class Job {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Column('char', { name: 'tenant_id', length: 36 })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column('char', { name: 'queue_id', length: 36 })
  queueId: string;

  @ManyToOne(() => Queue, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'queue_id' })
  queue: Queue;

  @Column('enum', {
    enum: JobStatus,
    default: JobStatus.QUEUED,
  })
  status: JobStatus;

  @Column('tinyint', { default: 5 })
  priority: number;

  @Column('json')
  payload: any;

  @Column('json', { nullable: true })
  result: any | null;

  @Column('varchar', { name: 'idempotency_key', length: 255, nullable: true })
  idempotencyKey: string | null;

  @Column('tinyint', { name: 'max_attempts', default: 3 })
  maxAttempts: number;

  @Column('tinyint', { name: 'attempt_count', default: 0 })
  attemptCount: number;

  @Column('datetime', { name: 'scheduled_at', precision: 3, nullable: true })
  scheduledAt: Date | null;

  @Column('datetime', { name: 'execute_at', precision: 3, nullable: true })
  executeAt: Date | null;

  @Column('int', { name: 'ttl_seconds', nullable: true })
  ttlSeconds: number | null;

  @Column('int', { name: 'timeout_seconds', default: 30 })
  timeoutSeconds: number;

  @Column('varchar', { name: 'cron', length: 255, nullable: true })
  cron: string | null;

  @Column('char', { name: 'worker_id', length: 36, nullable: true })
  workerId: string | null;

  @Column('datetime', { name: 'started_at', precision: 3, nullable: true })
  startedAt: Date | null;

  @Column('datetime', { name: 'completed_at', precision: 3, nullable: true })
  completedAt: Date | null;

  @VersionColumn({ default: 1 })
  version: number;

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
