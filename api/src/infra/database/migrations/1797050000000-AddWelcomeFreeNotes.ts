import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Notes a new account gets once, free, at sign-up: chosen by the platform admin (0 when unset,
 * which gives none). Until now this was fixed at 5 in the code.
 */
export class AddWelcomeFreeNotes1797050000000 implements MigrationInterface {
  private schema(runner: QueryRunner): string {
    const options = runner.connection.options;
    return runner.connection.driver.escape(
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas',
    );
  }

  async up(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.platform_payment_settings
      ADD COLUMN welcome_free_notes smallint CHECK (welcome_free_notes BETWEEN 0 AND 100)`);
  }

  async down(runner: QueryRunner): Promise<void> {
    const s = this.schema(runner);
    await runner.query(`ALTER TABLE ${s}.platform_payment_settings
      DROP COLUMN welcome_free_notes`);
  }
}
