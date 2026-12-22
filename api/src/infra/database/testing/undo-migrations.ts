import type { DataSource } from 'typeorm';

/**
 * Undoes the newest migrations until `name` (the migration class name, with its timestamp) is no
 * longer applied, the named one included. Tests that need the schema as it was before a migration
 * call this instead of counting `undoLastMigration()`, so a migration added later needs no change
 * in them.
 */
export async function undoMigrationsThrough(
  db: DataSource,
  schema: string,
  name: string,
  options?: { transaction?: 'all' | 'none' | 'each' },
): Promise<void> {
  const applied = async (): Promise<string[]> => {
    const rows: Array<{ name: string }> = await db.query(
      `SELECT name FROM "${schema}".migrations ORDER BY id DESC`,
    );
    return rows.map((row) => row.name);
  };
  const before = await applied();
  if (!before.includes(name))
    throw new Error(`Migration ${name} is not applied in ${schema}`);
  for (let undone = 0; undone < before.length; undone++) {
    await db.undoLastMigration(options);
    if (!(await applied()).includes(name)) return;
  }
}
