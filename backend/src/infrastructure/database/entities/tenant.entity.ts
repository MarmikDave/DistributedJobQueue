import {
  Entity,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('tenants')
export class Tenant {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Column('varchar', { length: 100, unique: true })
  name: string;

  @Column('varchar', { length: 50, unique: true })
  slug: string;

  @Column('enum', { enum: ['free', 'pro', 'enterprise'], default: 'free' })
  plan: 'free' | 'pro' | 'enterprise';

  @Column('int', { name: 'max_queues', default: 10 })
  maxQueues: number;

  @Column('int', { name: 'max_jobs_sec', default: 100 })
  maxJobsSec: number;

  @Column('int', { name: 'max_workers', default: 20 })
  maxWorkers: number;

  @Column('boolean', { name: 'is_active', default: true })
  isActive: boolean;

  @Column('varchar', { name: 'encryption_key', nullable: true, length: 255 })
  encryptionKey: string | null;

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
