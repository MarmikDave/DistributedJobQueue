import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1781809291699 implements MigrationInterface {
  name = 'InitialSchema1781809291699';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE \`tenants\` (\`id\` char(36) NOT NULL, \`name\` varchar(100) NOT NULL, \`slug\` varchar(50) NOT NULL, \`plan\` enum ('free', 'pro', 'enterprise') NOT NULL DEFAULT 'free', \`max_queues\` int NOT NULL DEFAULT '10', \`max_jobs_sec\` int NOT NULL DEFAULT '100', \`max_workers\` int NOT NULL DEFAULT '20', \`is_active\` tinyint NOT NULL DEFAULT 1, \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3), UNIQUE INDEX \`IDX_32731f181236a46182a38c992a\` (\`name\`), UNIQUE INDEX \`IDX_2310ecc5cb8be427097154b18f\` (\`slug\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`users\` (\`id\` char(36) NOT NULL, \`tenant_id\` char(36) NOT NULL, \`email\` varchar(255) NOT NULL, \`password_hash\` varchar(255) NOT NULL, \`role\` enum ('OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER') NOT NULL DEFAULT 'DEVELOPER', \`is_active\` tinyint NOT NULL DEFAULT 1, \`last_login\` datetime(3) NULL, \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX \`idx_tenant\` (\`tenant_id\`), UNIQUE INDEX \`uq_user_tenant_email\` (\`tenant_id\`, \`email\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`refresh_tokens\` (\`id\` char(36) NOT NULL, \`user_id\` char(36) NOT NULL, \`tenant_id\` char(36) NOT NULL, \`token_hash\` char(64) NOT NULL, \`expires_at\` datetime(3) NOT NULL, \`revoked\` tinyint NOT NULL DEFAULT 0, \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX \`idx_user\` (\`user_id\`), UNIQUE INDEX \`idx_token_hash\` (\`token_hash\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`queues\` (\`id\` char(36) NOT NULL, \`tenant_id\` char(36) NOT NULL, \`name\` varchar(100) NOT NULL, \`max_concurrency\` int NOT NULL DEFAULT '5', \`default_priority\` tinyint NOT NULL DEFAULT '5', \`max_retries\` tinyint NOT NULL DEFAULT '3', \`backoff_type\` enum ('fixed', 'linear', 'exponential') NOT NULL DEFAULT 'exponential', \`backoff_base_ms\` int NOT NULL DEFAULT '1000', \`backoff_max_ms\` int NOT NULL DEFAULT '60000', \`rate_limit_rpm\` int NULL, \`max_depth\` int NULL, \`paused\` tinyint NOT NULL DEFAULT 0, \`deleted_at\` datetime(3) NULL, \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3), INDEX \`idx_tenant\` (\`tenant_id\`), UNIQUE INDEX \`uq_queue_tenant_name\` (\`tenant_id\`, \`name\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`jobs\` (\`id\` char(36) NOT NULL, \`tenant_id\` char(36) NOT NULL, \`queue_id\` char(36) NOT NULL, \`status\` enum ('QUEUED', 'DELAYED', 'RESERVED', 'PROCESSING', 'COMPLETED', 'RETRY_SCHEDULED', 'DEAD_LETTER', 'CANCELLED', 'EXPIRED') NOT NULL DEFAULT 'QUEUED', \`priority\` tinyint NOT NULL DEFAULT '5', \`payload\` json NOT NULL, \`result\` json NULL, \`idempotency_key\` varchar(255) NULL, \`max_attempts\` tinyint NOT NULL DEFAULT '3', \`attempt_count\` tinyint NOT NULL DEFAULT '0', \`scheduled_at\` datetime(3) NULL, \`execute_at\` datetime(3) NULL, \`ttl_seconds\` int NULL, \`worker_id\` char(36) NULL, \`started_at\` datetime(3) NULL, \`completed_at\` datetime(3) NULL, \`version\` int NOT NULL DEFAULT '1', \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3), INDEX \`idx_idempotency\` (\`tenant_id\`, \`idempotency_key\`), INDEX \`idx_execute_at\` (\`execute_at\`), INDEX \`idx_tenant_status\` (\`tenant_id\`, \`status\`), INDEX \`idx_tenant_queue_status\` (\`tenant_id\`, \`queue_id\`, \`status\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`job_attempts\` (\`id\` char(36) NOT NULL, \`job_id\` char(36) NOT NULL, \`tenant_id\` char(36) NOT NULL, \`attempt_num\` tinyint NOT NULL, \`worker_id\` char(36) NULL, \`started_at\` datetime(3) NULL, \`completed_at\` datetime(3) NULL, \`status\` enum ('COMPLETED', 'FAILED', 'TIMEOUT', 'CANCELLED') NOT NULL, \`error_message\` text NULL, \`error_stack\` text NULL, \`duration_ms\` int NULL, INDEX \`idx_job\` (\`job_id\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`workers\` (\`id\` char(36) NOT NULL, \`tenant_id\` char(36) NOT NULL, \`hostname\` varchar(255) NOT NULL, \`queue_names\` json NOT NULL, \`max_concurrency\` int NOT NULL DEFAULT '5', \`version\` varchar(50) NULL, \`status\` enum ('ACTIVE', 'PAUSED', 'STALE', 'OFFLINE') NOT NULL DEFAULT 'ACTIVE', \`registered_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), \`last_heartbeat\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX \`idx_tenant_status\` (\`tenant_id\`, \`status\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`dead_letter_jobs\` (\`id\` char(36) NOT NULL, \`job_id\` char(36) NOT NULL, \`tenant_id\` char(36) NOT NULL, \`queue_id\` char(36) NOT NULL, \`payload\` json NOT NULL, \`last_error\` text NULL, \`total_attempts\` tinyint NOT NULL, \`moved_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), \`requeued_at\` datetime(3) NULL, \`requeued_by\` char(36) NULL, INDEX \`idx_moved_at\` (\`moved_at\`), INDEX \`idx_tenant_queue\` (\`tenant_id\`, \`queue_id\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`rate_limit_rules\` (\`id\` char(36) NOT NULL, \`tenant_id\` char(36) NOT NULL, \`queue_id\` char(36) NULL, \`limit_count\` int NOT NULL, \`window_ms\` int NOT NULL, \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `CREATE TABLE \`audit_logs\` (\`id\` char(36) NOT NULL, \`tenant_id\` char(36) NOT NULL, \`actor_id\` char(36) NOT NULL, \`actor_email\` varchar(255) NOT NULL, \`action\` varchar(100) NOT NULL, \`resource_type\` varchar(50) NOT NULL, \`resource_id\` char(36) NOT NULL, \`before_state\` json NULL, \`after_state\` json NULL, \`ip_address\` varchar(45) NULL, \`user_agent\` varchar(500) NULL, \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX \`idx_resource\` (\`resource_type\`, \`resource_id\`), INDEX \`idx_tenant_time\` (\`tenant_id\`, \`created_at\`), PRIMARY KEY (\`id\`)) ENGINE=InnoDB`,
    );
    await queryRunner.query(
      `ALTER TABLE \`users\` ADD CONSTRAINT \`FK_109638590074998bb72a2f2cf08\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`refresh_tokens\` ADD CONSTRAINT \`FK_3ddc983c5f7bcf132fd8732c3f4\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`queues\` ADD CONSTRAINT \`FK_1caa5edd6bd193924bcf09d3e6c\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`jobs\` ADD CONSTRAINT \`FK_6da9e1074e2c60f9c4a422a0a62\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`jobs\` ADD CONSTRAINT \`FK_d3dd10faf9e337471b5325cd13f\` FOREIGN KEY (\`queue_id\`) REFERENCES \`queues\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`job_attempts\` ADD CONSTRAINT \`FK_06ce9767b0657d2349e666081a7\` FOREIGN KEY (\`job_id\`) REFERENCES \`jobs\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`workers\` ADD CONSTRAINT \`FK_f07a9188bb685556ab4012ba9a3\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`dead_letter_jobs\` ADD CONSTRAINT \`FK_f3de1c2aad40c1fb9300d67c6ba\` FOREIGN KEY (\`job_id\`) REFERENCES \`jobs\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`dead_letter_jobs\` ADD CONSTRAINT \`FK_7f35b299bb4bcb503959e3b67a0\` FOREIGN KEY (\`queue_id\`) REFERENCES \`queues\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`rate_limit_rules\` ADD CONSTRAINT \`FK_da51cde81dfd328b62a200ab180\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`rate_limit_rules\` ADD CONSTRAINT \`FK_b0c8e80a00908a3be1041e7536f\` FOREIGN KEY (\`queue_id\`) REFERENCES \`queues\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE \`audit_logs\` ADD CONSTRAINT \`FK_6f18d459490bb48923b1f40bdb7\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`audit_logs\` DROP FOREIGN KEY \`FK_6f18d459490bb48923b1f40bdb7\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`rate_limit_rules\` DROP FOREIGN KEY \`FK_b0c8e80a00908a3be1041e7536f\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`rate_limit_rules\` DROP FOREIGN KEY \`FK_da51cde81dfd328b62a200ab180\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`dead_letter_jobs\` DROP FOREIGN KEY \`FK_7f35b299bb4bcb503959e3b67a0\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`dead_letter_jobs\` DROP FOREIGN KEY \`FK_f3de1c2aad40c1fb9300d67c6ba\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`workers\` DROP FOREIGN KEY \`FK_f07a9188bb685556ab4012ba9a3\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`job_attempts\` DROP FOREIGN KEY \`FK_06ce9767b0657d2349e666081a7\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`jobs\` DROP FOREIGN KEY \`FK_d3dd10faf9e337471b5325cd13f\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`jobs\` DROP FOREIGN KEY \`FK_6da9e1074e2c60f9c4a422a0a62\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`queues\` DROP FOREIGN KEY \`FK_1caa5edd6bd193924bcf09d3e6c\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`refresh_tokens\` DROP FOREIGN KEY \`FK_3ddc983c5f7bcf132fd8732c3f4\``,
    );
    await queryRunner.query(
      `ALTER TABLE \`users\` DROP FOREIGN KEY \`FK_109638590074998bb72a2f2cf08\``,
    );
    await queryRunner.query(`DROP INDEX \`idx_tenant_time\` ON \`audit_logs\``);
    await queryRunner.query(`DROP INDEX \`idx_resource\` ON \`audit_logs\``);
    await queryRunner.query(`DROP TABLE \`audit_logs\``);
    await queryRunner.query(`DROP TABLE \`rate_limit_rules\``);
    await queryRunner.query(
      `DROP INDEX \`idx_tenant_queue\` ON \`dead_letter_jobs\``,
    );
    await queryRunner.query(
      `DROP INDEX \`idx_moved_at\` ON \`dead_letter_jobs\``,
    );
    await queryRunner.query(`DROP TABLE \`dead_letter_jobs\``);
    await queryRunner.query(`DROP INDEX \`idx_tenant_status\` ON \`workers\``);
    await queryRunner.query(`DROP TABLE \`workers\``);
    await queryRunner.query(`DROP INDEX \`idx_job\` ON \`job_attempts\``);
    await queryRunner.query(`DROP TABLE \`job_attempts\``);
    await queryRunner.query(
      `DROP INDEX \`idx_tenant_queue_status\` ON \`jobs\``,
    );
    await queryRunner.query(`DROP INDEX \`idx_tenant_status\` ON \`jobs\``);
    await queryRunner.query(`DROP INDEX \`idx_execute_at\` ON \`jobs\``);
    await queryRunner.query(`DROP INDEX \`idx_idempotency\` ON \`jobs\``);
    await queryRunner.query(`DROP TABLE \`jobs\``);
    await queryRunner.query(
      `DROP INDEX \`uq_queue_tenant_name\` ON \`queues\``,
    );
    await queryRunner.query(`DROP INDEX \`idx_tenant\` ON \`queues\``);
    await queryRunner.query(`DROP TABLE \`queues\``);
    await queryRunner.query(
      `DROP INDEX \`idx_token_hash\` ON \`refresh_tokens\``,
    );
    await queryRunner.query(`DROP INDEX \`idx_user\` ON \`refresh_tokens\``);
    await queryRunner.query(`DROP TABLE \`refresh_tokens\``);
    await queryRunner.query(`DROP INDEX \`uq_user_tenant_email\` ON \`users\``);
    await queryRunner.query(`DROP INDEX \`idx_tenant\` ON \`users\``);
    await queryRunner.query(`DROP TABLE \`users\``);
    await queryRunner.query(
      `DROP INDEX \`IDX_2310ecc5cb8be427097154b18f\` ON \`tenants\``,
    );
    await queryRunner.query(
      `DROP INDEX \`IDX_32731f181236a46182a38c992a\` ON \`tenants\``,
    );
    await queryRunner.query(`DROP TABLE \`tenants\``);
  }
}
