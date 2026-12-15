import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

export type EmailLogStatus = 'queued' | 'sent' | 'failed';

export interface EmailLogEntry {
  emailId: string;
  kind: string;
  recipient: string;
  subject: string | null;
  status: EmailLogStatus;
  attempts: number;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const EMAIL_LOG_RETENTION_DAYS = 30;
const LIST_MAX = 200;

/** Keeps what the provider says, never a whole stack: short and without line breaks. */
export function shortError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/\s+/g, ' ').trim().slice(0, 500) || 'Erro desconhecido';
}

/**
 * The e-mail log (Admin → E-mails). Every write is best effort: a log that cannot be written
 * never stops an e-mail. Without a database (unit tests, some tools) it does nothing.
 */
@Injectable()
export class EmailLogStore {
  private readonly logger = new Logger(EmailLogStore.name);

  constructor(
    @Optional() @InjectDataSource() private readonly db?: DataSource,
  ) {}

  private table(): string | null {
    if (!this.db) return null;
    const options = this.db.options;
    const schema =
      'schema' in options ? (options.schema ?? 'rgnotas') : 'rgnotas';
    return `${this.db.driver.escape(schema)}.email_log`;
  }

  private async write(sql: (table: string) => string, params: unknown[]) {
    const table = this.table();
    if (!table) return;
    try {
      await this.db!.query(sql(table), params);
    } catch (error) {
      this.logger.warn({
        event: 'email_log_write_failed',
        error: shortError(error),
      });
    }
  }

  queued(input: {
    emailId: string;
    kind: string;
    recipient: string;
    subject: string | null;
  }) {
    return this.write(
      (t) =>
        `INSERT INTO ${t} (email_id, kind, recipient, subject) VALUES ($1, $2, $3, $4) ON CONFLICT (email_id) DO NOTHING`,
      [
        input.emailId,
        input.kind.slice(0, 40),
        input.recipient.trim().toLowerCase().slice(0, 320),
        input.subject?.slice(0, 300) ?? null,
      ],
    );
  }

  sent(emailId: string, attempts: number, providerId: string | null) {
    return this.write(
      (t) =>
        `UPDATE ${t} SET status = 'sent', attempts = $2, provider_id = $3, error = NULL, updated_at = now() WHERE email_id = $1`,
      [emailId, attempts, providerId?.slice(0, 200) ?? null],
    );
  }

  /** One try failed; the queue may try again, so it stays queued with the last error. */
  attemptFailed(emailId: string, attempts: number, error: string) {
    return this.write(
      (t) =>
        `UPDATE ${t} SET attempts = $2, error = $3, updated_at = now() WHERE email_id = $1 AND status <> 'sent'`,
      [emailId, attempts, error],
    );
  }

  /** The queue gave up. */
  failed(emailId: string, attempts: number, error: string) {
    return this.write(
      (t) =>
        `UPDATE ${t} SET status = 'failed', attempts = $2, error = COALESCE(error, $3), updated_at = now() WHERE email_id = $1 AND status <> 'sent'`,
      [emailId, attempts, error],
    );
  }

  async list(filter: {
    q?: string;
    status?: EmailLogStatus;
    limit?: number;
  }): Promise<EmailLogEntry[]> {
    const table = this.table();
    if (!table) return [];
    const where: string[] = [];
    const params: unknown[] = [];
    const q = filter.q?.trim().toLowerCase();
    if (q) {
      params.push(`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      where.push(
        `(recipient LIKE $${params.length} OR lower(coalesce(subject, '')) LIKE $${params.length})`,
      );
    }
    if (filter.status) {
      params.push(filter.status);
      where.push(`status = $${params.length}`);
    }
    params.push(Math.min(Math.max(filter.limit ?? 100, 1), LIST_MAX));
    const rows: Array<{
      email_id: string;
      kind: string;
      recipient: string;
      subject: string | null;
      status: EmailLogStatus;
      attempts: number;
      error: string | null;
      created_at: Date;
      updated_at: Date;
    }> = await this.db!.query(
      `SELECT email_id, kind, recipient, subject, status, attempts, error, created_at, updated_at FROM ${table}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT $${params.length}`,
      params,
    );
    return rows.map((r) => ({
      emailId: r.email_id,
      kind: r.kind,
      recipient: r.recipient,
      subject: r.subject,
      status: r.status,
      attempts: Number(r.attempts),
      error: r.error,
      createdAt: new Date(r.created_at),
      updatedAt: new Date(r.updated_at),
    }));
  }

  async prune(now = new Date()): Promise<void> {
    const cutoff = new Date(
      now.getTime() - EMAIL_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    );
    await this.write((t) => `DELETE FROM ${t} WHERE created_at < $1`, [cutoff]);
  }
}
