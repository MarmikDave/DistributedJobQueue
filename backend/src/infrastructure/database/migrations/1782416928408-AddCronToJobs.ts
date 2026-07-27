import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCronToJobs1782416928408 implements MigrationInterface {
  name = 'AddCronToJobs1782416928408';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`jobs\` ADD \`cron\` varchar(255) NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE \`jobs\` DROP COLUMN \`cron\``);
  }
}
