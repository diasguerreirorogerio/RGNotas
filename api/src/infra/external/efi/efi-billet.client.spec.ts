import { EfiBilletClient } from './efi-billet.client';
import type { EfiRequest, EfiResponse } from './efi-pix.client';

const ok = (body: unknown, status = 200): EfiResponse => ({
  status,
  body: JSON.stringify(body),
});

function fake(routes: (request: EfiRequest) => EfiResponse) {
  const calls: EfiRequest[] = [];
  const transport = jest.fn((request: EfiRequest) => {
    calls.push(request);
    if (request.url.endsWith('/v1/authorize'))
      return Promise.resolve(ok({ access_token: 'tok-1', expires_in: 600 }));
    return Promise.resolve(routes(request));
  });
  return { calls, transport };
}

const credentials = {
  sandbox: true,
  clientId: 'Client_Id_abc',
  clientSecret: 'Client_Secret_xyz',
  certificate: Buffer.from('p12'),
};

const INPUT = {
  customId: 'nfcob-1',
  description: 'NF-e 77 - Padaria Boa',
  amountCents: 15000,
  expireAt: '2026-12-15',
  payer: { name: 'Maria Souza', taxId: '123.456.789-09', email: 'm@x.com' },
  message: 'Referente a NF-e 77',
  notificationUrl: 'https://api.example.com/v1/webhooks/efi-billet/u/t',
};

describe('EfiBilletClient', () => {
  it('creates a boleto with Pix in one step on the sandbox, with the payer and the notice URL', async () => {
    const { calls, transport } = fake(() =>
      ok({
        code: 200,
        data: {
          charge_id: 4711,
          barcode: '23793.38128 60000.000003 00000.000400 1 99990000015000',
          pix: { qrcode: '000201bolix', qrcode_image: 'data:image/svg' },
          link: 'https://link',
          billet_link: 'https://boleto',
          pdf: { charge: 'https://boleto.pdf' },
          status: 'waiting',
        },
      }),
    );
    const billet = await new EfiBilletClient(
      credentials,
      transport,
    ).createBillet(INPUT);
    const auth = calls[0];
    expect(auth.url).toBe('https://cobrancas-h.api.efipay.com.br/v1/authorize');
    expect(auth.headers.Authorization).toBe(
      `Basic ${Buffer.from('Client_Id_abc:Client_Secret_xyz').toString('base64')}`,
    );
    const post = calls[1];
    expect(post.url).toBe(
      'https://cobrancas-h.api.efipay.com.br/v1/charge/one-step',
    );
    expect(post.headers.Authorization).toBe('Bearer tok-1');
    expect(JSON.parse(post.body!)).toEqual({
      items: [{ name: 'NF-e 77 - Padaria Boa', value: 15000, amount: 1 }],
      metadata: {
        custom_id: 'nfcob-1',
        notification_url: 'https://api.example.com/v1/webhooks/efi-billet/u/t',
      },
      payment: {
        banking_billet: {
          expire_at: '2026-12-15',
          customer: {
            name: 'Maria Souza',
            cpf: '12345678909',
            email: 'm@x.com',
          },
          message: 'Referente a NF-e 77',
        },
      },
    });
    expect(billet).toEqual({
      chargeId: 4711,
      barcode: '23793.38128 60000.000003 00000.000400 1 99990000015000',
      pixCode: '000201bolix',
      pixQrCodeImage: 'data:image/svg',
      link: 'https://boleto',
      pdfUrl: 'https://boleto.pdf',
    });
  });

  it('sends a company as juridical_person and drops a notice URL that is not https', async () => {
    const { calls, transport } = fake(() =>
      ok({ data: { charge_id: 1, barcode: '1' } }),
    );
    await new EfiBilletClient(
      { ...credentials, sandbox: false },
      transport,
    ).createBillet({
      ...INPUT,
      payer: { name: 'Padaria Boa Ltda', taxId: '12.345.678/0001-95' },
      notificationUrl: 'http://localhost/v1/webhooks/efi-billet/u/t',
    });
    expect(calls[1].url).toBe(
      'https://cobrancas.api.efipay.com.br/v1/charge/one-step',
    );
    const body = JSON.parse(calls[1].body!) as {
      metadata: Record<string, unknown>;
      payment: { banking_billet: { customer: unknown } };
    };
    expect(body.metadata).toEqual({ custom_id: 'nfcob-1' });
    expect(body.payment.banking_billet.customer).toEqual({
      juridical_person: {
        corporate_name: 'Padaria Boa Ltda',
        cnpj: '12345678000195',
      },
    });
  });

  it('refuses a payer without CPF or CNPJ before calling Efí', async () => {
    const { transport } = fake(() => ok({}));
    await expect(
      new EfiBilletClient(credentials, transport).createBillet({
        ...INPUT,
        payer: { name: 'Maria', taxId: '' },
      }),
    ).rejects.toMatchObject({ response: { code: 'BOLETO_CUSTOMER_INVALID' } });
    expect(transport).not.toHaveBeenCalled();
  });

  it('reads paid and settled as paid, anything else as open', async () => {
    let status = 'waiting';
    const { transport } = fake(() =>
      ok({
        data: {
          charge_id: 4711,
          status,
          total: 15000,
          paid_at: '2026-12-11 10:00:00',
        },
      }),
    );
    const client = new EfiBilletClient(credentials, transport);
    await expect(client.getBillet(4711)).resolves.toMatchObject({
      paid: false,
      totalCents: 15000,
    });
    for (status of ['paid', 'settled'])
      await expect(client.getBillet(4711)).resolves.toMatchObject({
        paid: true,
      });
    for (status of ['unpaid', 'canceled', 'identified'])
      await expect(client.getBillet(4711)).resolves.toMatchObject({
        paid: false,
      });
  });

  it('cancels with PUT /v1/charge/{id}/cancel, reusing the token', async () => {
    const { calls, transport } = fake(() => ok({ code: 200 }));
    const client = new EfiBilletClient(credentials, transport);
    await client.cancelBillet(4711);
    await client.cancelBillet(4712);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST https://cobrancas-h.api.efipay.com.br/v1/authorize',
      'PUT https://cobrancas-h.api.efipay.com.br/v1/charge/4711/cancel',
      'PUT https://cobrancas-h.api.efipay.com.br/v1/charge/4712/cancel',
    ]);
  });

  it('says the boleto API is not enabled when Efí refuses the token', async () => {
    const transport = jest.fn(() => Promise.resolve(ok({}, 401)));
    await expect(
      new EfiBilletClient(credentials, transport).cancelBillet(1),
    ).rejects.toMatchObject({ response: { code: 'BOLETO_NOT_ENABLED' } });
  });

  it("passes Efí's validation message on a rejected boleto", async () => {
    const { transport } = fake(() =>
      ok(
        {
          code: 3500034,
          error: 'validation_error',
          error_description: {
            property: '/payment/banking_billet/expire_at',
            message: 'data de vencimento inválida',
          },
        },
        400,
      ),
    );
    await expect(
      new EfiBilletClient(credentials, transport).createBillet(INPUT),
    ).rejects.toMatchObject({
      response: {
        code: 'PIX_PROVIDER_ERROR',
        message: 'Efí: validation_error: data de vencimento inválida',
      },
    });
  });
});
