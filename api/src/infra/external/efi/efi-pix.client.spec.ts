import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EfiPixClient,
  assertEfiCertificate,
  efiCents,
  newEfiTxid,
  type EfiRequest,
  type EfiResponse,
} from './efi-pix.client';

const ok = (body: unknown, status = 200): EfiResponse => ({
  status,
  body: JSON.stringify(body),
});

function fake(routes: (request: EfiRequest) => EfiResponse) {
  const calls: EfiRequest[] = [];
  const transport = jest.fn(async (request: EfiRequest) => {
    calls.push(request);
    if (request.url.endsWith('/oauth/token'))
      return ok({ access_token: 'tok-1', expires_in: 3600 });
    return routes(request);
  });
  return { calls, transport };
}

const credentials = {
  sandbox: true,
  clientId: 'Client_Id_abc',
  clientSecret: 'Client_Secret_xyz',
  certificate: Buffer.from('p12'),
};

describe('EfiPixClient', () => {
  it('returns a paid charge with PUT /v2/pix/{e2eId}/devolucao/{id}', async () => {
    const { calls, transport } = fake((request) => {
      if (request.method === 'GET')
        return ok({
          txid: 'tx1',
          pix: [{ endToEndId: 'E123', valor: '12.90' }],
        });
      return ok({ id: 'rf1', rtrId: 'D999', status: 'EM_PROCESSAMENTO' });
    });
    const result = await new EfiPixClient(credentials, transport).refund(
      'tx1',
      'rf1',
      1290,
    );
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.url).toBe(
      'https://pix-h.api.efipay.com.br/v2/pix/E123/devolucao/rf1',
    );
    expect(JSON.parse(put.body!)).toEqual({ valor: '12.90' });
    expect(result).toEqual({ status: 'processing', reference: 'D999' });
  });

  it('reads a finished and a refused refund', async () => {
    const answer = (status: string) =>
      fake((request) =>
        request.method === 'GET'
          ? ok({ pix: [{ endToEndId: 'E1', valor: '1.00' }] })
          : ok({ status }),
      ).transport;
    expect(
      (
        await new EfiPixClient(credentials, answer('DEVOLVIDO')).refund(
          't',
          'r',
          100,
        )
      ).status,
    ).toBe('done');
    expect(
      (
        await new EfiPixClient(credentials, answer('NAO_REALIZADO')).refund(
          't',
          'r',
          100,
        )
      ).status,
    ).toBe('rejected');
  });

  it('refuses to refund a charge that has no Pix received', async () => {
    const { transport } = fake(() => ok({ txid: 't', pix: [] }));
    await expect(
      new EfiPixClient(credentials, transport).refund('t', 'r', 100),
    ).rejects.toMatchObject({
      response: { code: 'PIX_REFUND_UNAVAILABLE' },
    });
  });

  it('gets one OAuth token with Basic auth and reuses it until it expires', async () => {
    let now = 1_000_000;
    const { calls, transport } = fake(() => ok({ webhookUrl: 'https://x' }));
    const client = new EfiPixClient(credentials, transport, () => now);
    await client.getWebhook('chave@x.com');
    await client.getWebhook('chave@x.com');
    const tokenCalls = calls.filter((c) => c.url.endsWith('/oauth/token'));
    expect(tokenCalls).toHaveLength(1);
    expect(tokenCalls[0].url).toBe(
      'https://pix-h.api.efipay.com.br/oauth/token',
    );
    expect(tokenCalls[0].headers.Authorization).toBe(
      `Basic ${Buffer.from('Client_Id_abc:Client_Secret_xyz').toString('base64')}`,
    );
    expect(JSON.parse(tokenCalls[0].body!)).toEqual({
      grant_type: 'client_credentials',
    });
    expect(calls[1].headers.Authorization).toBe('Bearer tok-1');
    now += 3600 * 1000;
    await client.getWebhook('chave@x.com');
    expect(calls.filter((c) => c.url.endsWith('/oauth/token'))).toHaveLength(2);
  });

  it('uses the real API outside homologação', async () => {
    const { calls, transport } = fake(() => ok({}));
    await new EfiPixClient(
      { ...credentials, sandbox: false },
      transport,
    ).accessToken();
    expect(calls[0].url).toBe('https://pix.api.efipay.com.br/oauth/token');
  });

  it('says the credentials are wrong when the token is refused', async () => {
    const transport = jest.fn(async () => ok({ error: 'invalid_client' }, 401));
    await expect(
      new EfiPixClient(credentials, transport).accessToken(),
    ).rejects.toMatchObject({ response: { code: 'EFI_CREDENTIALS_INVALID' } });
  });

  it('creates an immediate charge with the payer and returns the code and the QR', async () => {
    const { calls, transport } = fake((request) => {
      if (request.method === 'PUT')
        return ok(
          {
            txid: 'abc',
            pixCopiaECola: '000201...',
            loc: { id: 7 },
            status: 'ATIVA',
          },
          201,
        );
      return ok({
        qrcode: '000201...',
        imagemQrcode: 'data:image/png;base64,AAA',
        linkVisualizacao: 'https://pix.efi/v/7',
      });
    });
    const charge = await new EfiPixClient(credentials, transport).createCharge({
      txid: 'abc',
      amountCents: 1990,
      expiresInSeconds: 3600,
      pixKey: 'chave@x.com',
      description: 'RGNotas 10 notas',
      payer: { name: 'Ana', taxId: '123.456.789-09' },
    });
    expect(charge).toEqual({
      txid: 'abc',
      brCode: '000201...',
      qrCodeImage: 'data:image/png;base64,AAA',
      paymentLinkUrl: 'https://pix.efi/v/7',
    });
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.url).toBe('https://pix-h.api.efipay.com.br/v2/cob/abc');
    expect(JSON.parse(put.body!)).toEqual({
      calendario: { expiracao: 3600 },
      devedor: { cpf: '12345678909', nome: 'Ana' },
      valor: { original: '19.90' },
      chave: 'chave@x.com',
      solicitacaoPagador: 'RGNotas 10 notas',
    });
    expect(calls.some((c) => c.url.endsWith('/v2/loc/7/qrcode'))).toBe(true);
  });

  it('still returns the code when the QR picture fails', async () => {
    const { transport } = fake((request) =>
      request.method === 'PUT'
        ? ok({ txid: 'abc', pixCopiaECola: 'BR', loc: { id: 7 } })
        : ok({ nome: 'erro' }, 500),
    );
    const charge = await new EfiPixClient(credentials, transport).createCharge({
      txid: 'abc',
      amountCents: 100,
      expiresInSeconds: 60,
      pixKey: 'k',
    });
    expect(charge).toMatchObject({
      brCode: 'BR',
      qrCodeImage: null,
      paymentLinkUrl: null,
    });
  });

  it('reads the charge with the Pix received', async () => {
    const { transport } = fake(() =>
      ok({
        txid: 'abc',
        status: 'CONCLUIDA',
        valor: { original: '19.90' },
        pix: [{ valor: '19.90', horario: '2026-12-10T12:00:00.000Z' }],
      }),
    );
    expect(
      await new EfiPixClient(credentials, transport).getCharge('abc'),
    ).toEqual({
      txid: 'abc',
      status: 'CONCLUIDA',
      amountCents: 1990,
      paidCents: 1990,
      paidAt: new Date('2026-12-10T12:00:00.000Z'),
    });
  });

  it('registers the webhook without mTLS towards us and cancels charges', async () => {
    const { calls, transport } = fake(() => ok({}));
    const client = new EfiPixClient(credentials, transport);
    await client.setWebhook(
      'chave@x.com',
      'https://api/v1/webhooks/efi-pix/t?ignorar=',
    );
    await client.cancelCharge('abc');
    const put = calls.find((c) => c.url.includes('/v2/webhook/'))!;
    expect(put.url).toBe(
      'https://pix-h.api.efipay.com.br/v2/webhook/chave%40x.com',
    );
    expect(put.headers['x-skip-mtls-checking']).toBe('true');
    expect(JSON.parse(put.body!)).toEqual({
      webhookUrl: 'https://api/v1/webhooks/efi-pix/t?ignorar=',
    });
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(JSON.parse(patch.body!)).toEqual({
      status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR',
    });
  });

  it('answers null for a key without webhook', async () => {
    const { transport } = fake(() =>
      ok({ nome: 'webhook_nao_encontrado' }, 404),
    );
    expect(
      await new EfiPixClient(credentials, transport).getWebhook('k'),
    ).toBeNull();
  });

  it('removes the key webhook, and a missing one is fine', async () => {
    const { calls, transport } = fake((request) =>
      request.method === 'DELETE'
        ? ok({ nome: 'webhook_nao_encontrado' }, 404)
        : ok({}),
    );
    await new EfiPixClient(credentials, transport).deleteWebhook('a@b.com');
    expect(calls.find((c) => c.method === 'DELETE')!.url).toBe(
      'https://pix-h.api.efipay.com.br/v2/webhook/a%40b.com',
    );
  });

  it('turns Efí errors into 400 with its message, and outages into 502, never with credentials', async () => {
    const { transport } = fake((request) =>
      request.method === 'PUT'
        ? ok(
            {
              nome: 'valor_invalido',
              mensagem: 'Campo valor.original inválido',
            },
            400,
          )
        : ok({}, 503),
    );
    const client = new EfiPixClient(credentials, transport);
    await expect(
      client.createCharge({
        txid: 'a',
        amountCents: 1,
        expiresInSeconds: 1,
        pixKey: 'k',
      }),
    ).rejects.toMatchObject({
      status: 400,
      response: {
        message: 'Efí: valor_invalido: Campo valor.original inválido',
      },
    });
    await expect(client.getCharge('a')).rejects.toMatchObject({ status: 502 });
    const unreachable = new EfiPixClient(
      credentials,
      jest.fn(async () => {
        throw new Error('ECONNRESET');
      }),
    );
    await expect(unreachable.accessToken()).rejects.toMatchObject({
      status: 502,
      response: { message: 'Efí could not be reached' },
    });
  });

  it('makes txids Efí accepts and reads amounts', () => {
    expect(newEfiTxid()).toMatch(/^[a-f0-9]{32}$/);
    expect(efiCents('10.5')).toBe(1050);
    expect(efiCents('0.01')).toBe(1);
    expect(efiCents(undefined)).toBe(0);
  });
});

describe('assertEfiCertificate', () => {
  it('refuses a file that is not a .p12', () => {
    expect(() =>
      assertEfiCertificate(Buffer.from('not a certificate')),
    ).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'EFI_CERTIFICATE_INVALID' }),
      }),
    );
  });

  const openssl = (() => {
    try {
      execFileSync('openssl', ['version'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  })();
  (openssl ? it : it.skip)(
    'accepts a .p12 without password and refuses one with',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'efi-p12-'));
      try {
        const key = join(dir, 'k.pem');
        const cert = join(dir, 'c.pem');
        execFileSync(
          'openssl',
          [
            'req',
            '-x509',
            '-newkey',
            'rsa:2048',
            '-nodes',
            '-keyout',
            key,
            '-out',
            cert,
            '-days',
            '1',
            '-subj',
            '/CN=efi-test',
          ],
          { stdio: 'ignore' },
        );
        const open = join(dir, 'open.p12');
        const locked = join(dir, 'locked.p12');
        execFileSync(
          'openssl',
          [
            'pkcs12',
            '-export',
            '-inkey',
            key,
            '-in',
            cert,
            '-out',
            open,
            '-passout',
            'pass:',
          ],
          { stdio: 'ignore' },
        );
        execFileSync(
          'openssl',
          [
            'pkcs12',
            '-export',
            '-inkey',
            key,
            '-in',
            cert,
            '-out',
            locked,
            '-passout',
            'pass:secret',
          ],
          { stdio: 'ignore' },
        );
        expect(() => assertEfiCertificate(readFileSync(open))).not.toThrow();
        expect(() => assertEfiCertificate(readFileSync(locked))).toThrow();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
