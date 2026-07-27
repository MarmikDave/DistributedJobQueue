import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTimeoutSecondsToJobs1782500000000 implements MigrationInterface {
  name = 'AddTimeoutSecondsToJobs1782500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`jobs\` ADD \`timeout_seconds\` int NOT NULL DEFAULT '30'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`jobs\` DROP COLUMN \`timeout_seconds\``,
    );
  }
}
