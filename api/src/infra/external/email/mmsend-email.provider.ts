import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import { Resend } from 'resend';
import { formatFromHeader } from './email-templates';

export type SendEmailInput = {
  to: string[];
  subject: string;
  html: string;
  text?: string;
  attachments?: Array<{
    filename: string;
    content: Buffer | string;
    contentType: string;
  }>;
  idempotencyKey?: string;
  /** Sender name shown to the reader (the issuing company); the address stays RGNotas's. */
  fromName?: string;
  /** Where the reader's reply goes. */
  replyTo?: string;
  /** A whole From header (`Name <address>`), for a sender other than EMAIL_FROM. Wins over `fromName`. */
  from?: string;
  /** Extra message headers, e.g. List-Unsubscribe. */
  headers?: Record<string, string>;
};

export type SendEmailOutput = {
  id: string;
};

/** The provider refused the message itself (bad address, invalid content): sending it again cannot work. */
export class PermanentEmailError extends Error {}

type EmailTransport = 'resend' | 'smtp';

const asBoolean = (value: unknown): boolean =>
  value === true || value === 'true' || value === '1';

/** An SMTP reply code from a nodemailer error, when the server answered one. */
function smtpResponseCode(error: unknown): number | undefined {
  const code = (error as { responseCode?: unknown } | null)?.responseCode;
  return typeof code === 'number' ? code : undefined;
}

/**
 * Sends the app's e-mail. `EMAIL_TRANSPORT=resend` (the default) uses a Resend-compatible HTTP API
 * (Resend, MillionSend); `EMAIL_TRANSPORT=smtp` uses any SMTP server (for example a local Postfix
 * with DKIM). The class name is kept because it is injected across the app.
 */
@Injectable()
export class MillionSendEmailProvider {
  private readonly transport: EmailTransport;
  private readonly client: Resend | null;
  private readonly smtp: Transporter | null;
  private readonly from: string;
  private readonly fromAddress: string;

  constructor(private readonly config: ConfigService) {
    const production = this.config.get<string>('NODE_ENV') === 'production';
    this.transport =
      this.config.get<string>('EMAIL_TRANSPORT', 'resend') === 'smtp'
        ? 'smtp'
        : 'resend';
    const from = this.config.get<string>(
      'EMAIL_FROM',
      'RGNotas <noreply@rgconnect.tech>',
    );
    this.from = from;
    this.fromAddress = /<([^<>]+)>\s*$/.exec(from)?.[1] ?? from.trim();

    if (this.transport === 'smtp') {
      const host = this.config.get<string>('SMTP_HOST', '');
      if (!host && production) {
        throw new Error(
          'SMTP_HOST is required in production when EMAIL_TRANSPORT=smtp',
        );
      }
      const user = this.config.get<string>('SMTP_USER', '');
      const pass = this.config.get<string>('SMTP_PASS', '');
      this.client = null;
      this.smtp = host
        ? createTransport({
            host,
            port: Number(this.config.get('SMTP_PORT', 25)) || 25,
            secure: asBoolean(this.config.get('SMTP_SECURE', false)),
            ignoreTLS: asBoolean(this.config.get('SMTP_IGNORE_TLS', false)),
            ...(user ? { auth: { user, pass } } : {}),
          })
        : null;
      return;
    }

    const apiKey = this.config.get<string>('RESEND_API_KEY', '');
    const baseUrl = this.config.get<string>(
      'RESEND_BASE_URL',
      'https://api.resend.com',
    );
    if (!apiKey && production) {
      throw new Error('RESEND_API_KEY is required in production');
    }
    this.client = apiKey ? new Resend(apiKey, { baseUrl }) : null;
    this.smtp = null;
  }

  async send(input: SendEmailInput): Promise<SendEmailOutput> {
    if (this.transport === 'smtp') return this.sendSmtp(input);
    if (!this.client) {
      throw new Error('RESEND_API_KEY is required to send email');
    }

    const result = await this.client.emails.send(
      {
        from: this.fromHeader(input),
        ...(input.replyTo ? { replyTo: input.replyTo } : {}),
        ...(input.headers && Object.keys(input.headers).length > 0
          ? { headers: input.headers }
          : {}),
        to: input.to,
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
        ...(input.attachments
          ? {
              attachments: input.attachments.map((a) => ({
                filename: a.filename,
                // MillionSend only accepts base64 strings; a raw Buffer is
                // serialized as an object and rejected with a 422.
                content: Buffer.isBuffer(a.content)
                  ? a.content.toString('base64')
                  : a.content,
                contentType: a.contentType,
              })),
            }
          : {}),
      },
      input.idempotencyKey
        ? { idempotencyKey: input.idempotencyKey }
        : undefined,
    );

    if (result.error) {
      const message = `MillionSend API error: ${result.error.message}`;
      const status = result.error.statusCode;
      if (status === 400 || status === 422)
        throw new PermanentEmailError(message);
      throw new Error(message);
    }

    if (!result.data?.id) {
      throw new Error(
        `MillionSend returned no email ID: ${JSON.stringify(result)}`,
      );
    }

    return { id: result.data.id };
  }

  private fromHeader(input: SendEmailInput): string {
    return (
      input.from ??
      (input.fromName
        ? formatFromHeader(input.fromName, this.fromAddress)
        : this.from)
    );
  }

  /**
   * SMTP has no idempotency key: a job that is retried after the server accepted the message
   * can deliver it twice. A 5xx reply is permanent (the server refused this message); a 4xx
   * reply or a network error is temporary and the queue retries.
   */
  private async sendSmtp(input: SendEmailInput): Promise<SendEmailOutput> {
    if (!this.smtp) {
      throw new Error('SMTP_HOST is required to send email');
    }
    try {
      const info = (await this.smtp.sendMail({
        from: this.fromHeader(input),
        to: input.to,
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
        ...(input.replyTo ? { replyTo: input.replyTo } : {}),
        ...(input.headers && Object.keys(input.headers).length > 0
          ? { headers: input.headers }
          : {}),
        ...(input.attachments
          ? {
              attachments: input.attachments.map((a) =>
                Buffer.isBuffer(a.content)
                  ? {
                      filename: a.filename,
                      content: a.content,
                      contentType: a.contentType,
                    }
                  : {
                      filename: a.filename,
                      content: a.content,
                      encoding: 'base64',
                      contentType: a.contentType,
                    },
              ),
            }
          : {}),
      })) as { messageId?: string };
      if (!info.messageId)
        throw new Error('SMTP server returned no message ID');
      return { id: info.messageId };
    } catch (error) {
      const code = smtpResponseCode(error);
      const message = `SMTP error: ${error instanceof Error ? error.message : String(error)}`;
      if (code !== undefined && code >= 500 && code < 600)
        throw new PermanentEmailError(message);
      throw new Error(message, { cause: error });
    }
  }
}
