import { Job } from 'bullmq';
import { MillionSendEmailProvider } from '@/infra/external/email/mmsend-email.provider';
import { WebhookOutboxService } from '@/modules/webhooks-config/application/webhook-outbox.service';
import { IWebhookConfigRepository } from '@/modules/webhooks-config/domain/webhook-config.repository';
import { EmailProcessor, maskEmail } from './email.processor';
import type { EmailJobData } from './email-job.types';

describe('EmailProcessor', () => {
  const mockProvider = {
    send: jest.fn().mockResolvedValue({ id: 'email_123' }),
  } as unknown as jest.Mocked<MillionSendEmailProvider>;

  const mockOutbox = {
    enqueue: jest.fn().mockResolvedValue(undefined),
  } as unknown as jest.Mocked<WebhookOutboxService>;

  const mockConfigRepo = {
    findByTenantIdAndEvent: jest.fn(),
  } as unknown as jest.Mocked<IWebhookConfigRepository>;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const processor = new EmailProcessor(
    mockProvider,
    mockOutbox,
    mockConfigRepo,
  );

  describe('invoice failure → webhook outbox', () => {
    it('enqueues webhook when invoice fails after retries', async () => {
      mockProvider.send.mockRejectedValue(new Error('API error'));
      mockConfigRepo.findByTenantIdAndEvent.mockResolvedValueOnce([
        {
          id: 'cfg_1',
          tenantId: 'tenant_1',
          events: ['email.failed'],
          active: true,
          url: 'https://example.com/webhook',
          secret: 'secret',
          environment: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);

      const job = {
        data: {
          emailId: 'inv_001',
          to: 'client@example.com',
          subject: 'Nota Fiscal',
          html: '<p>Nota</p>',
          kind: 'invoice',
          customerName: 'João',
          customerTaxId: '12345678909',
          serviceDescription: 'Dev',
          amount: '250.00',
          nfseNumber: 1234,
          accessKey: 'key123',
          tenantId: 'tenant_1',
          apiKeyEnvironment: 'live',
        },
        attemptsMade: 3,
        id: 'job_1',
      } as Job<EmailJobData>;

      await processor.failed(job);

      expect(mockOutbox.enqueue).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant_1',
          eventType: 'email.failed',
        }),
      );
    });
  });

  describe('rendered email jobs', () => {
    it('sends the html and plain text it was given', async () => {
      mockProvider.send.mockResolvedValue({ id: 'email_1' });
      const job = {
        data: {
          emailId: 'welcome_001',
          to: 'user@example.com',
          kind: 'welcome',
          email: { subject: 'Assunto', html: '<p>Corpo</p>', text: 'Corpo' },
        },
        id: 'job_3',
      } as unknown as Job<EmailJobData>;

      await processor.process(job);

      expect(mockProvider.send).toHaveBeenCalledWith({
        to: ['user@example.com'],
        subject: 'Assunto',
        html: '<p>Corpo</p>',
        text: 'Corpo',
      });
    });

    it('passes the sender, reply-to and headers a notice asks for', async () => {
      mockProvider.send.mockResolvedValue({ id: 'email_2' });
      const job = {
        data: {
          emailId: 'notice_001',
          to: 'user@example.com',
          kind: 'notice',
          email: {
            subject: 'Assunto',
            html: '<p>Corpo</p>',
            text: 'Corpo',
            from: 'Equipe RGNotas <resumo@rgconnect.tech>',
            replyTo: 'contato@rgconnect.tech',
            headers: { 'List-Unsubscribe': '<https://x.test/u>' },
          },
        },
        id: 'job_4',
      } as unknown as Job<EmailJobData>;

      await processor.process(job);

      expect(mockProvider.send).toHaveBeenCalledWith({
        to: ['user@example.com'],
        subject: 'Assunto',
        html: '<p>Corpo</p>',
        text: 'Corpo',
        from: 'Equipe RGNotas <resumo@rgconnect.tech>',
        replyTo: 'contato@rgconnect.tech',
        headers: { 'List-Unsubscribe': '<https://x.test/u>' },
      });
    });

    it('sends a notice under a sender name (the company that charges), on EMAIL_FROM', async () => {
      mockProvider.send.mockResolvedValue({ id: 'email_3' });
      const job = {
        data: {
          emailId: 'notice_003',
          to: 'user@example.com',
          kind: 'notice',
          email: {
            subject: 'Cobrança',
            html: '<p>Pix</p>',
            text: 'Pix',
            fromName: 'Padaria Boa',
          },
        },
        id: 'job_5',
      } as unknown as Job<EmailJobData>;

      await processor.process(job);

      expect(mockProvider.send).toHaveBeenCalledWith({
        to: ['user@example.com'],
        subject: 'Cobrança',
        html: '<p>Pix</p>',
        text: 'Pix',
        fromName: 'Padaria Boa',
      });
    });

    it('sends the attached files of a notice (the invoice PDF) as bytes', async () => {
      const job = {
        data: {
          emailId: 'notice_002',
          to: 'user@example.com',
          kind: 'notice',
          email: {
            subject: 'Fatura',
            html: '<p>Fatura</p>',
            text: 'Fatura',
            attachments: [
              {
                filename: 'fatura.pdf',
                contentBase64: Buffer.from('%PDF-1.3').toString('base64'),
                contentType: 'application/pdf',
              },
            ],
          },
        },
        id: 'job_5',
      } as unknown as Job<EmailJobData>;

      await processor.process(job);

      expect(mockProvider.send).toHaveBeenCalledWith({
        to: ['user@example.com'],
        subject: 'Fatura',
        html: '<p>Fatura</p>',
        text: 'Fatura',
        attachments: [
          {
            filename: 'fatura.pdf',
            content: Buffer.from('%PDF-1.3'),
            contentType: 'application/pdf',
          },
        ],
      });
    });
  });

  describe('otp failure → silent discard', () => {
    it('does NOT enqueue webhook for otp failure', async () => {
      mockProvider.send.mockRejectedValue(new Error('API error'));
      mockConfigRepo.findByTenantIdAndEvent.mockResolvedValueOnce([]);

      const job = {
        data: {
          emailId: 'otp_001',
          to: 'user@example.com',
          email: { subject: 'Código', html: '<p>123456</p>', text: '123456' },
          kind: 'otp',
          code: '123456',
          expiresInMinutes: 5,
          productKey: 'rgnotas',
        },
        attemptsMade: 3,
        id: 'job_2',
      } as unknown as Job<EmailJobData>;

      await processor.failed(job);

      expect(mockOutbox.enqueue).not.toHaveBeenCalled();
    });
  });
});

describe('EmailProcessor e-mail log', () => {
  const log = {
    sent: jest.fn().mockResolvedValue(undefined),
    attemptFailed: jest.fn().mockResolvedValue(undefined),
    failed: jest.fn().mockResolvedValue(undefined),
  };
  const provider = { send: jest.fn() };
  const processor = new EmailProcessor(
    provider as never,
    { enqueue: jest.fn() } as never,
    { findByTenantIdAndEvent: jest.fn().mockResolvedValue([]) } as never,
    log as never,
  );
  const job = (over: Record<string, unknown> = {}) =>
    ({
      data: {
        emailId: 'notice_1',
        to: 'maria@cliente.test',
        email: { subject: 'Recibo', html: '<p>ok</p>' },
        kind: 'notice',
      },
      attemptsMade: 0,
      ...over,
    }) as unknown as Job<EmailJobData>;

  beforeEach(() => jest.clearAllMocks());

  it('notes the send with the try number and the provider id', async () => {
    provider.send.mockResolvedValueOnce({ id: 'msg-1' });
    await processor.process(job({ attemptsMade: 1 }));
    expect(log.sent).toHaveBeenCalledWith('notice_1', 2, 'msg-1');
  });

  it('notes each failed try and the final failure, then lets the queue retry', async () => {
    provider.send.mockRejectedValueOnce(
      new Error('SMTP 550\n mailbox unavailable'),
    );
    await expect(processor.process(job())).rejects.toThrow('SMTP 550');
    expect(log.attemptFailed).toHaveBeenCalledWith(
      'notice_1',
      1,
      'SMTP 550 mailbox unavailable',
    );
    await processor.failed(job({ attemptsMade: 3, failedReason: 'SMTP 550' }));
    expect(log.failed).toHaveBeenCalledWith('notice_1', 3, 'SMTP 550');
  });
});

describe('maskEmail', () => {
  it('keeps only the first letter and the domain', () => {
    expect(maskEmail('fulana@gmail.com')).toBe('f***@gmail.com');
    expect(maskEmail('sem-arroba')).toBe('***');
  });
});
