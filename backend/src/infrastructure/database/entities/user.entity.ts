import {
  Entity,
  Column,
  PrimaryColumn,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
  Index,
} from 'typeorm';
import { Tenant } from './tenant.entity';

@Entity('users')
@Unique('uq_user_tenant_email', ['tenantId', 'email'])
export class User {
  @PrimaryColumn('char', { length: 36 })
  id: string;

  @Index('idx_tenant')
  @Column('char', { name: 'tenant_id', length: 36 })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column('varchar', { length: 255 })
  email: string;

  @Column('varchar', { name: 'password_hash', length: 255 })
  passwordHash: string;

  @Column('enum', {
    enum: ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER'],
    default: 'DEVELOPER',
  })
  role: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER';

  @Column('boolean', { name: 'is_active', default: true })
  isActive: boolean;

  @Column('datetime', { name: 'last_login', precision: 3, nullable: true })
  lastLogin: Date | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  createdAt: Date;
}
