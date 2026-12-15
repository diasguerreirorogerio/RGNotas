import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createTypeOrmOptions } from '@/infra/database/typeorm.options';
import { installRlsConnectionScope } from '@/infra/database/rls-connection-scope';
import { RlsConnectionScopeService } from '@/infra/database/rls-connection-scope.service';
import { runWithTenant } from '@/infra/persistence/typeorm/tenant-context.storage';
import { EmailLogStore } from './email-log.store';

const url = process.env.MIGRATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('_test'))
)
  throw new Error('Postgres integration requires a local _test database');
const describePostgres = url ? describe : describe.skip;
const schema = `email_log_test_${randomUUID().replaceAll('-', '')}`;
const role = `${schema}_runtime`;

describePostgres('e-mail log (runtime role)', () => {
  let admin: DataSource;
  let runtime: DataSource;
  let log: EmailLogStore;

  beforeAll(async () => {
    admin = new DataSource(
      createTypeOrmOptions({ url: url!, schema, ssl: false, logging: false }),
    );
    await admin.initialize();
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await admin.runMigrations();
    const password = randomBytes(24).toString('hex');
    await admin.query(
      `CREATE ROLE "${role}" LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS NOINHERIT`,
    );
    const [owner]: Array<{ role: string }> = await admin.query(
      'SELECT current_user AS role',
    );
    execFileSync(
      'psql',
      [
        url!,
        '-w',
        '-v',
        `runtime_role=${role}`,
        '-v',
        `migration_role=${owner.role}`,
        '-v',
        `app_schema=${schema}`,
        '-f',
        resolve(process.cwd(), 'scripts/provision-runtime-role.sql'),
      ],
      { stdio: 'pipe' },
    );
    const runtimeUrl = new URL(url!);
    runtimeUrl.username = role;
    runtimeUrl.password = password;
    const options = createTypeOrmOptions({
      url: runtimeUrl.toString(),
      schema,
      ssl: false,
      logging: false,
    });
    runtime = new DataSource({
      ...options,
      extra: { ...options.extra, max: 1 },
    });
    await runtime.initialize();
    installRlsConnectionScope(runtime);
    await new RlsConnectionScopeService(runtime).onModuleInit();
    log = new EmailLogStore(runtime);
  }, 60000);

  afterAll(async () => {
    if (runtime?.isInitialized) await runtime.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await admin.query(`DROP ROLE IF EXISTS "${role}"`);
      await admin.destroy();
    }
  });

  it('follows an e-mail from the queue to sent or failed, inside or outside a tenant', async () => {
    await log.queued({
      emailId: 'notice_1',
      kind: 'notice',
      recipient: ' Maria@Cliente.TEST ',
      subject: 'Recebemos o pagamento do plano Solo',
    });
    await runWithTenant(randomUUID(), () =>
      log.queued({
        emailId: 'otp_1',
        kind: 'otp',
        recipient: 'joao@cliente.test',
        subject: null,
      }),
    );
    // A second note of the same job changes nothing.
    await log.queued({
      emailId: 'notice_1',
      kind: 'notice',
      recipient: 'outro@cliente.test',
      subject: 'Outro',
    });

    await log.attemptFailed('notice_1', 1, 'SMTP 421 tente depois');
    let [row] = await log.list({ q: 'maria' });
    expect(row).toMatchObject({
      recipient: 'maria@cliente.test',
      status: 'queued',
      attempts: 1,
      error: 'SMTP 421 tente depois',
    });

    await log.sent('notice_1', 2, 'msg-1');
    [row] = await log.list({ q: 'maria' });
    expect(row).toMatchObject({ status: 'sent', attempts: 2, error: null });
    // A late "failed" never turns a sent e-mail into a failure.
    await log.failed('notice_1', 3, 'tarde demais');
    [row] = await log.list({ q: 'maria' });
    expect(row.status).toBe('sent');

    await log.failed('otp_1', 3, 'caixa inexistente');
    const failed = await log.list({ status: 'failed' });
    expect(failed.map((r) => r.emailId)).toEqual(['otp_1']);
    expect(failed[0].subject).toBeNull();

    expect((await log.list({ q: 'plano solo' })).map((r) => r.emailId)).toEqual(
      ['notice_1'],
    );
    // LIKE wildcards are plain text in the search.
    expect(await log.list({ q: '%' })).toEqual([]);
  });

  it('keeps 30 days', async () => {
    await admin.query(
      `INSERT INTO "${schema}".email_log (email_id, kind, recipient, created_at) VALUES ('old_1', 'notice', 'velho@cliente.test', now() - interval '31 days')`,
    );
    await log.prune();
    const ids = (await log.list({ limit: 200 })).map((r) => r.emailId);
    expect(ids).not.toContain('old_1');
    expect(ids).toContain('notice_1');
  });
});
