import {
  Entity,
  Column,
  PrimaryColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Job } from './job.entity';

export enum AttemptStatus {
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  TIMEOUT = 'TIMEOUT',
  CANCELLED = 'CANCELLED',
}

@Entity('job_attempts')
export class JobAttempt {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Index('idx_job')
  @Column('char', { name: 'job_id', length: 36 })
  jobId: string;

  @ManyToOne(() => Job, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'job_id' })
  job: Job;

  @Column('char', { name: 'tenant_id', length: 36 })
  tenantId: string;

  @Column('tinyint', { name: 'attempt_num' })
  attemptNum: number;

  @Column('char', { name: 'worker_id', length: 36, nullable: true })
  workerId: string | null;

  @Column('datetime', { name: 'started_at', precision: 3, nullable: true })
  startedAt: Date | null;

  @Column('datetime', { name: 'completed_at', precision: 3, nullable: true })
  completedAt: Date | null;

  @Column('enum', {
    enum: AttemptStatus,
  })
  status: AttemptStatus;

  @Column('text', { name: 'error_message', nullable: true })
  errorMessage: string | null;

  @Column('text', { name: 'error_stack', nullable: true })
  errorStack: string | null;

  @Column('int', { name: 'duration_ms', nullable: true })
  durationMs: number | null;
}
