import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddEncryptionKeyToTenants1782416928409 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`tenants\` ADD \`encryption_key\` varchar(255) NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE \`tenants\` DROP COLUMN \`encryption_key\``,
    );
  }
}
