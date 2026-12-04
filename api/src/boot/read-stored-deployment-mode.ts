/**
 * Standalone script (run by stored-deployment-mode.ts before the app loads): prints the mode saved
 * in Admin → Cobrança, or nothing. Exits 1 when the database cannot be read.
 */
import { Client } from 'pg';
import { createDatabaseSsl } from '../infra/database/typeorm.options';

const truthy = (value: string | undefined) =>
  value === 'true' || value === '1' || value === 'yes';

/** The SQL error codes of a missing table or column: a database not migrated yet. */
const NOT_MIGRATED = new Set(['42P01', '42703']);

export async function readStoredDeploymentMode(
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const schema = env.DB_SCHEMA || 'rgnotas';
  if (!/^[a-z_][a-z0-9_]*$/i.test(schema)) throw new Error('Invalid DB_SCHEMA');
  const client = new Client({
    connectionString: env.DATABASE_URL,
    ssl: createDatabaseSsl({
      ssl: truthy(env.DB_SSL),
      sslRejectUnauthorized:
        env.DB_SSL_REJECT_UNAUTHORIZED === undefined
          ? undefined
          : truthy(env.DB_SSL_REJECT_UNAUTHORIZED),
      sslCa: env.DB_SSL_CA,
    }),
    connectionTimeoutMillis: 5000,
    statement_timeout: 3000,
    application_name: 'rgnotas-boot',
  });
  await client.connect();
  try {
    const result = await client.query<{ deployment_mode: string | null }>(
      `SELECT deployment_mode FROM "${schema}".platform_payment_settings WHERE id = 1`,
    );
    return result.rows[0]?.deployment_mode ?? '';
  } catch (error) {
    if (NOT_MIGRATED.has((error as { code?: string }).code ?? '')) return '';
    throw error;
  } finally {
    await client.end();
  }
}

if (require.main === module)
  readStoredDeploymentMode().then(
    (mode) => process.stdout.write(mode),
    (error: unknown) => {
      process.stderr.write(
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    },
  );
