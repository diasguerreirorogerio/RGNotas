import { ConfigService } from '@nestjs/config';

const mockSendMail = jest.fn<
  Promise<{ messageId?: string }>,
  [{ attachments?: unknown[] }]
>();
const mockCreateTransport = jest.fn(() => ({ sendMail: mockSendMail }));

jest.mock('nodemailer', () => ({
  createTransport: (...args: unknown[]) =>
    (mockCreateTransport as (...a: unknown[]) => unknown)(...args),
}));

import {
  MillionSendEmailProvider,
  PermanentEmailError,
} from './mmsend-email.provider';

const configWith = (env: Record<string, unknown>) =>
  ({
    get: jest.fn((key: string, fallback?: unknown) =>
      key in env ? env[key] : fallback,
    ),
  }) as unknown as ConfigService;

const SMTP = {
  EMAIL_TRANSPORT: 'smtp',
  SMTP_HOST: 'postfix',
  EMAIL_FROM: 'RGNotas <noreply@rgconnect.tech>',
};

describe('MillionSendEmailProvider over SMTP', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSendMail.mockResolvedValue({ messageId: '<abc@rgconnect.tech>' });
  });

  it('connects to SMTP_HOST on port 25 without auth by default', () => {
    new MillionSendEmailProvider(configWith(SMTP));
    expect(mockCreateTransport).toHaveBeenCalledWith({
      host: 'postfix',
      port: 25,
      secure: false,
      ignoreTLS: false,
    });
  });

  it('honors port, TLS flags and credentials (also given as strings)', () => {
    new MillionSendEmailProvider(
      configWith({
        ...SMTP,
        SMTP_PORT: '465',
        SMTP_SECURE: 'true',
        SMTP_IGNORE_TLS: false,
        SMTP_USER: 'mailer',
        SMTP_PASS: 'secret',
      }),
    );
    expect(mockCreateTransport).toHaveBeenCalledWith({
      host: 'postfix',
      port: 465,
      secure: true,
      ignoreTLS: false,
      auth: { user: 'mailer', pass: 'secret' },
    });
  });

  it('sends the message with from, reply-to, headers and text', async () => {
    const provider = new MillionSendEmailProvider(configWith(SMTP));
    const out = await provider.send({
      to: ['cliente@example.com'],
      subject: 'Nota emitida',
      html: '<p>ok</p>',
      text: 'ok',
      fromName: 'Padaria Estrela',
      replyTo: 'padaria@example.com',
      headers: { 'List-Unsubscribe': '<https://example.com/u>' },
      idempotencyKey: 'ignored-by-smtp',
    });
    expect(out).toEqual({ id: '<abc@rgconnect.tech>' });
    expect(mockSendMail).toHaveBeenCalledWith({
      from: 'Padaria Estrela <noreply@rgconnect.tech>',
      to: ['cliente@example.com'],
      subject: 'Nota emitida',
      html: '<p>ok</p>',
      text: 'ok',
      replyTo: 'padaria@example.com',
      headers: { 'List-Unsubscribe': '<https://example.com/u>' },
    });
  });

  it('passes Buffer attachments as is and string attachments as base64', async () => {
    const provider = new MillionSendEmailProvider(configWith(SMTP));
    const pdf = Buffer.from('%PDF');
    await provider.send({
      to: ['a@example.com'],
      subject: 's',
      html: 'h',
      attachments: [
        { filename: 'a.pdf', content: pdf, contentType: 'application/pdf' },
        {
          filename: 'b.xml',
          content: 'PHhtbC8+',
          contentType: 'application/xml',
        },
      ],
    });
    expect(mockSendMail.mock.calls[0][0].attachments).toEqual([
      { filename: 'a.pdf', content: pdf, contentType: 'application/pdf' },
      {
        filename: 'b.xml',
        content: 'PHhtbC8+',
        encoding: 'base64',
        contentType: 'application/xml',
      },
    ]);
  });

  it('turns a 5xx refusal into PermanentEmailError', async () => {
    mockSendMail.mockRejectedValue(
      Object.assign(new Error('550 5.1.1 user unknown'), { responseCode: 550 }),
    );
    const provider = new MillionSendEmailProvider(configWith(SMTP));
    await expect(
      provider.send({ to: ['x@example.com'], subject: 's', html: 'h' }),
    ).rejects.toBeInstanceOf(PermanentEmailError);
  });

  it('keeps 4xx replies and network errors retryable', async () => {
    const provider = new MillionSendEmailProvider(configWith(SMTP));
    for (const error of [
      Object.assign(new Error('451 try later'), { responseCode: 451 }),
      Object.assign(new Error('connect ECONNREFUSED'), {
        code: 'ECONNREFUSED',
      }),
    ]) {
      mockSendMail.mockRejectedValueOnce(error);
      const sent = provider.send({
        to: ['x@example.com'],
        subject: 's',
        html: 'h',
      });
      await expect(sent).rejects.toThrow(/SMTP error/);
      await expect(
        provider.send({ to: ['x@example.com'], subject: 's', html: 'h' }),
      ).resolves.toEqual({ id: '<abc@rgconnect.tech>' });
    }
    mockSendMail.mockRejectedValueOnce(
      Object.assign(new Error('451 try later'), { responseCode: 451 }),
    );
    await expect(
      provider.send({ to: ['x@example.com'], subject: 's', html: 'h' }),
    ).rejects.not.toBeInstanceOf(PermanentEmailError);
  });

  it('requires SMTP_HOST in production, and not RESEND_API_KEY', () => {
    expect(
      () =>
        new MillionSendEmailProvider(
          configWith({ EMAIL_TRANSPORT: 'smtp', NODE_ENV: 'production' }),
        ),
    ).toThrow('SMTP_HOST is required in production');
    expect(
      () =>
        new MillionSendEmailProvider(
          configWith({ ...SMTP, NODE_ENV: 'production' }),
        ),
    ).not.toThrow();
  });

  it('fails clearly when sending without SMTP_HOST outside production', async () => {
    const provider = new MillionSendEmailProvider(
      configWith({ EMAIL_TRANSPORT: 'smtp' }),
    );
    await expect(
      provider.send({ to: ['x@example.com'], subject: 's', html: 'h' }),
    ).rejects.toThrow('SMTP_HOST is required to send email');
  });
});
