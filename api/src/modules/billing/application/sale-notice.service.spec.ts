import type { PaymentIntent } from '../domain/payment-intent';
import { saleConfirmed } from '../domain/sale-confirmed.event';
import { SaleNoticeService } from './sale-notice.service';

const TENANT = '11111111-1111-4111-8111-111111111111';

function intent(over: Partial<PaymentIntent> = {}): PaymentIntent {
  return {
    id: 'pay-1',
    tenantId: TENANT,
    kind: 'plan',
    planSlug: 'teste-pix',
    cycle: 'annual',
    units: null,
    amountCents: 1,
    discountCents: 11,
    provider: 'efi',
    providerRef: 'ref-1',
    idempotencyKey: 'k',
    status: 'paid',
    expiresAt: null,
    paidAt: new Date('2026-12-11T14:27:00Z'),
    checkout: null,
    createdAt: new Date(),
    ...over,
  };
}

function build(
  opts: { admins?: string; found?: PaymentIntent | null; owner?: boolean } = {},
) {
  const found = opts.found === undefined ? intent() : opts.found;
  const intents = { findById: jest.fn(async () => found) };
  const billing = {
    plan: jest.fn(async (slug: string) => ({ slug, name: 'Teste Pix' })),
  };
  const recipients = {
    ownerUsersFor: jest.fn(async () =>
      opts.owner === false
        ? []
        : [{ name: 'Maria Cliente', email: 'maria@cliente.test' }],
    ),
  };
  const email = {
    enqueueNotice: jest
      .fn<Promise<void>, [string, unknown]>()
      .mockResolvedValue(undefined),
  };
  const env: Record<string, string | undefined> = {
    PLATFORM_ADMIN_EMAILS:
      opts.admins ?? 'Dono@Plataforma.test, socio@plataforma.test',
    APP_URL: 'https://painel.test/app',
  };
  const config = { get: (key: string) => env[key] };
  const service = new SaleNoticeService(
    intents as never,
    billing as never,
    recipients as never,
    email as never,
    config as never,
  );
  return { service, intents, email };
}

describe('SaleNoticeService', () => {
  it('e-mails every platform admin with what was sold, how and to whom', async () => {
    const f = build();
    await f.service.onSaleConfirmed(saleConfirmed(TENANT, 'pay-1'), [0]);
    expect(f.email.enqueueNotice).toHaveBeenCalledTimes(2);
    const [to, message] = f.email.enqueueNotice.mock.calls[0] as [
      string,
      { subject: string; html: string; text: string },
    ];
    expect(to).toBe('dono@plataforma.test');
    expect(f.email.enqueueNotice.mock.calls[1][0]).toBe(
      'socio@plataforma.test',
    );
    expect(message.subject).toContain('Nova venda: Plano Teste Pix (anual)');
    expect(message.subject).toMatch(/R\$\s?0,01/);
    expect(message.text).toContain('Pix (Efí)');
    expect(message.text).toContain('11/12/2026 às 11:27');
    expect(message.text).toMatch(/Desconto de cupom.*0,11/s);
    expect(message.text).toContain('Maria Cliente');
    expect(message.text).toContain('maria@cliente.test');
    expect(message.html).toContain('https://painel.test/app/admin');
  });

  it('describes extra invoices and card payments', async () => {
    const f = build({
      found: intent({
        kind: 'avulso',
        planSlug: null,
        cycle: null,
        units: 10,
        amountCents: 990,
        discountCents: null,
        provider: 'stripe',
      }),
      owner: false,
    });
    await f.service.send(TENANT, 'pay-1');
    const message = f.email.enqueueNotice.mock.calls[0][1] as {
      subject: string;
      text: string;
    };
    expect(message.subject).toContain('10 notas avulsas');
    expect(message.text).toContain('Cartão');
    expect(message.text).not.toContain('Desconto de cupom');
  });

  it('sends nothing when no admin e-mail is configured', async () => {
    const f = build({ admins: '' });
    await f.service.onSaleConfirmed(saleConfirmed(TENANT, 'pay-1'), [0]);
    expect(f.intents.findById).not.toHaveBeenCalled();
    expect(f.email.enqueueNotice).not.toHaveBeenCalled();
  });

  it('waits for the payment to be committed and gives up quietly', async () => {
    const pending = build({ found: intent({ status: 'pending' }) });
    await pending.service.onSaleConfirmed(
      saleConfirmed(TENANT, 'pay-1'),
      [0, 1],
    );
    expect(pending.intents.findById).toHaveBeenCalledTimes(2);
    expect(pending.email.enqueueNotice).not.toHaveBeenCalled();

    const failing = build();
    failing.email.enqueueNotice.mockRejectedValue(new Error('smtp down'));
    await expect(
      failing.service.onSaleConfirmed(saleConfirmed(TENANT, 'pay-1'), [0]),
    ).resolves.toBeUndefined();
  });
});
