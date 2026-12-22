import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type QueryRunner } from 'typeorm';
import {
  runAsSystem,
  runWithoutDatabaseScope,
} from '@/infra/persistence/typeorm/tenant-context.storage';
import { schemaQualifier } from './read/schema-qualifier';

export type AccountDeletionTarget = {
  email: string;
  deletedAt: Date | null;
  /** The person's own workspace (its id is the person's id); null when there is none. */
  ownTenant: { activeSubscription: boolean } | null;
};

export type AccountDeletionResult = {
  sessionsRevoked: number;
  apiKeysDeleted: number;
  mcpConnectionsRevoked: number;
  certificatesErased: number;
  customersDeleted: number;
  memberships: number;
};

/** What the dashboard shows for a closed account; the team sees the full reason in the audit. */
export const ACCOUNT_DELETED_REASON =
  'Conta excluída a pedido do titular (LGPD)';

/**
 * Admin → Usuários → "Excluir conta (LGPD)". One transaction erases the person's data and closes
 * their own workspace for good:
 * - the person: name and e-mail anonymized, social logins, sessions, codes and MCP grants gone,
 *   left every other workspace;
 * - the own workspace: blocked forever (suspended and `deleted_at`), API keys, invitations,
 *   saved customers and products deleted, certificates erased (the encrypted file, kept only as
 *   a tombstone), webhooks and their history deleted, integrations disconnected without their
 *   credentials, schedules cancelled and public download links revoked.
 * Issued invoices (XML, PDF and the customer data inside them) and the company stay, only for
 * the legal retention of fiscal records; nobody reaches them through the dashboard any more.
 */
@Injectable()
export class PlatformAccountDeletionRepository {
  private readonly t: (table: string) => string;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    this.t = schemaQualifier(dataSource);
  }

  async find(authUserId: string): Promise<AccountDeletionTarget | null> {
    const t = this.t;
    return this.run(async (runner) => {
      const rows = (await runner.query(
        `SELECT u.email, u.deleted_at,
                (te.id IS NOT NULL) AS own,
                coalesce(b.stripe_subscription_id IS NOT NULL
                  AND b.stripe_status IN ('active','trialing','past_due')
                  AND NOT coalesce(b.cancel_at_period_end, false), false) AS active_subscription
           FROM ${t('auth_users')} u
           LEFT JOIN ${t('tenants')} te ON te.id = u.id
           LEFT JOIN ${t('tenant_billing')} b ON b.tenant_id = te.id
          WHERE u.id = $1`,
        [authUserId],
      )) as Array<{
        email: string;
        deleted_at: Date | null;
        own: boolean;
        active_subscription: boolean;
      }>;
      const row = rows[0];
      if (!row) return null;
      return {
        email: row.email,
        deletedAt: row.deleted_at,
        ownTenant: row.own
          ? { activeSubscription: row.active_subscription }
          : null,
      };
    });
  }

  /** "Ver como o cliente" opens only a workspace the person is an active member of. */
  async isActiveMember(authUserId: string, tenantId: string): Promise<boolean> {
    const t = this.t;
    return this.run(async (runner) => {
      const rows = (await runner.query(
        `SELECT 1 FROM ${t('tenant_memberships')} m
           JOIN ${t('tenants')} te ON te.id = m.tenant_id
          WHERE m.auth_user_id = $1 AND m.tenant_id = $2 AND m.is_active
            AND te.deleted_at IS NULL`,
        [authUserId, tenantId],
      )) as unknown[];
      return rows.length > 0;
    });
  }

  /** Null when the person does not exist or was already deleted. */
  async erase(
    authUserId: string,
    now: Date,
  ): Promise<AccountDeletionResult | null> {
    const t = this.t;
    return this.run(async (runner) => {
      const count = async (sql: string, params: unknown[]) => {
        const result = (await runner.query(sql, params, true)) as {
          affected?: number;
        };
        return result.affected ?? 0;
      };
      const id = [authUserId];
      const at = [authUserId, now];

      const erased = await count(
        `UPDATE ${t('auth_users')}
            SET email = 'excluido-' || id || '@excluido.invalid', name = '',
                email_verified_at = NULL, weekly_summary_enabled = false,
                deleted_at = $2, updated_at = $2
          WHERE id = $1 AND deleted_at IS NULL`,
        at,
      );
      if (erased === 0) return null;

      await count(
        `DELETE FROM ${t('auth_identities')} WHERE auth_user_id = $1`,
        id,
      );
      await count(
        `DELETE FROM ${t('auth_authorization_codes')} WHERE auth_user_id = $1`,
        id,
      );
      await count(
        `DELETE FROM ${t('auth_user_two_factor')} WHERE auth_user_id = $1`,
        id,
      );
      await count(
        `DELETE FROM ${t('auth_two_factor_challenges')} WHERE auth_user_id = $1`,
        id,
      );
      const sessionsRevoked = await count(
        `UPDATE ${t('auth_sessions')} SET revoked_at = $2, updated_at = $2
          WHERE (auth_user_id = $1 OR active_tenant_id = $1) AND revoked_at IS NULL`,
        at,
      );
      const mcpConnectionsRevoked = await count(
        `UPDATE ${t('mcp_connections')} SET revoked_at = $2
          WHERE (auth_user_id = $1 OR tenant_id = $1) AND revoked_at IS NULL`,
        at,
      );
      const left = await count(
        `DELETE FROM ${t('tenant_memberships')} WHERE auth_user_id = $1 AND tenant_id <> $1`,
        id,
      );
      const closed = await count(
        `UPDATE ${t('tenant_memberships')} SET is_active = false, updated_at = $2
          WHERE tenant_id = $1 AND is_active`,
        at,
      );

      // The own workspace (same id as the person), when there is one.
      await count(
        `UPDATE ${t('tenants')}
            SET suspended_at = coalesce(suspended_at, $2), suspended_reason = $3,
                deleted_at = $2, updated_at = $2
          WHERE id = $1`,
        [authUserId, now, ACCOUNT_DELETED_REASON],
      );
      const apiKeysDeleted = await count(
        `DELETE FROM ${t('api_keys')} WHERE tenant_id = $1`,
        id,
      );
      await count(
        `DELETE FROM ${t('tenant_invitations')} WHERE tenant_id = $1`,
        id,
      );
      const certificatesErased = await count(
        `UPDATE ${t('nfse_certificates')}
            SET encrypted_blob = '\\x'::bytea, encrypted_dek = '\\x'::bytea,
                dek_iv = '\\x'::bytea, status = 'revoked',
                deleted_at = coalesce(deleted_at, $2)
          WHERE company_id IN (SELECT id FROM ${t('nfse_companies')} WHERE tenant_id = $1)
            AND octet_length(encrypted_blob) > 0`,
        at,
      );
      const customersDeleted = await count(
        `DELETE FROM ${t('customers')} WHERE tenant_id = $1`,
        id,
      );
      await count(
        `DELETE FROM ${t('service_favorites')} WHERE tenant_id = $1`,
        id,
      );
      await count(`DELETE FROM ${t('quotes')} WHERE tenant_id = $1`, id);
      await count(
        `DELETE FROM ${t('product_orders')} WHERE tenant_id = $1`,
        id,
      );
      // The orders go with their store (ON DELETE CASCADE), with the store's token and secret.
      await count(
        `DELETE FROM ${t('online_store_connections')} WHERE tenant_id = $1`,
        id,
      );
      await count(
        `DELETE FROM ${t('customer_portal_links')} WHERE tenant_id = $1`,
        id,
      );
      await count(`DELETE FROM ${t('cash_sessions')} WHERE tenant_id = $1`, id);
      await count(
        `DELETE FROM ${t('webhook_deliveries')} WHERE tenant_id = $1`,
        id,
      );
      await count(
        `DELETE FROM ${t('webhook_configs')} WHERE tenant_id = $1`,
        id,
      );
      await count(
        `UPDATE ${t('integration_connections')}
            SET state = 'disconnected', credentials_enc = '', updated_at = $2
          WHERE tenant_id = $1`,
        at,
      );
      await count(
        `UPDATE ${t('invoice_schedules')} SET status = 'cancelled', updated_at = $2
          WHERE tenant_id = $1 AND status IN ('active','paused')`,
        at,
      );
      await count(
        `UPDATE ${t('invoice_download_links')} SET revoked_at = $2
          WHERE tenant_id = $1 AND revoked_at IS NULL`,
        at,
      );
      await count(
        `UPDATE ${t('tenant_billing')} SET billing_email = NULL, updated_at = $2
          WHERE tenant_id = $1`,
        at,
      );

      return {
        sessionsRevoked,
        apiKeysDeleted,
        mcpConnectionsRevoked,
        certificatesErased,
        customersDeleted,
        memberships: left + closed,
      };
    });
  }

  /** One transaction under the `account-deletion` system scope (RLS opened only for it). */
  private async run<T>(work: (runner: QueryRunner) => Promise<T>): Promise<T> {
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    return runWithoutDatabaseScope(async () => {
      try {
        await runAsSystem('account-deletion', () => runner.startTransaction());
        const result = await work(runner);
        await runner.commitTransaction();
        return result;
      } catch (error) {
        try {
          await runner.rollbackTransaction();
        } catch {
          // keep the original error
        }
        throw error;
      } finally {
        await runner.release();
      }
    });
  }
}
