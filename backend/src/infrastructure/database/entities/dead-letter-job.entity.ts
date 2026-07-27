import {
  Entity,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Job } from './job.entity';
import { Queue } from './queue.entity';

@Entity('dead_letter_jobs')
@Index('idx_tenant_queue', ['tenantId', 'queueId'])
@Index('idx_moved_at', ['movedAt'])
export class DeadLetterJob {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Column('char', { name: 'job_id', length: 36 })
  jobId: string;

  @ManyToOne(() => Job, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'job_id' })
  job: Job;

  @Column('char', { name: 'tenant_id', length: 36 })
  tenantId: string;

  @Column('char', { name: 'queue_id', length: 36 })
  queueId: string;

  @ManyToOne(() => Queue, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'queue_id' })
  queue: Queue;

  @Column('json')
  payload: any;

  @Column('text', { name: 'last_error', nullable: true })
  lastError: string | null;

  @Column('tinyint', { name: 'total_attempts' })
  totalAttempts: number;

  @CreateDateColumn({
    name: 'moved_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  movedAt: Date;

  @Column('datetime', { name: 'requeued_at', precision: 3, nullable: true })
  requeuedAt: Date | null;

  @Column('char', { name: 'requeued_by', length: 36, nullable: true })
  requeuedBy: string | null;
}
