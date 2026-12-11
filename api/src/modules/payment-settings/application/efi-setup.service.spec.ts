import { EfiSetupService } from './efi-setup.service';

function setup(saved: Record<string, unknown> = {}) {
  let config = {
    ready: true,
    sandbox: true,
    clientId: 'id',
    clientSecret: 'secret',
    certificate: Buffer.from('p12'),
    pixKey: 'chave@rg.com',
    webhookToken: 'old-token',
    ...saved,
  };
  const settings = {
    efiConfig: () => config,
    save: jest.fn(async (patch: { efiWebhookToken?: string }) => {
      if (patch.efiWebhookToken !== undefined)
        config = { ...config, webhookToken: patch.efiWebhookToken };
    }),
  };
  const urls = { webhookUrl: () => 'https://api.x/v1/webhooks/stripe' };
  let registered: string | null = null;
  const client = {
    accessToken: jest.fn(async () => 'tok'),
    getWebhook: jest.fn(async () => registered),
    setWebhook: jest.fn(async (_key: string, url: string) => {
      registered = url;
    }),
  };
  const clientFor = jest.fn(() => client);
  const service = new EfiSetupService(
    settings as never,
    urls as never,
    clientFor as never,
  );
  return { service, settings, client, clientFor };
}

describe('EfiSetupService', () => {
  it('checks a new credential with Efí, merged with what is saved', async () => {
    const f = setup();
    await f.service.validate({
      efiClientSecret: 'new-secret',
      efiSandbox: false,
    });
    expect(f.clientFor).toHaveBeenCalledWith({
      sandbox: false,
      clientId: 'id',
      clientSecret: 'new-secret',
      certificate: Buffer.from('p12'),
    });
    expect(f.client.accessToken).toHaveBeenCalled();
  });

  it('does not call Efí for other fields, or while a credential is missing', async () => {
    const f = setup({ clientSecret: '' });
    await f.service.validate({ efiEnabled: true, efiPixKey: 'x' });
    await f.service.validate({ efiClientId: 'other' });
    expect(f.clientFor).not.toHaveBeenCalled();
  });

  it('refuses a file that is not a certificate before saving', async () => {
    const f = setup();
    await expect(
      f.service.validate({
        efiCertificate: Buffer.from('nope').toString('base64'),
      }),
    ).rejects.toMatchObject({ response: { code: 'EFI_CERTIFICATE_INVALID' } });
  });

  it('registers the key notifications with a new token kept out of the answer', async () => {
    const f = setup();
    const result = await f.service.provision('admin@x.com');
    const url = f.client.setWebhook.mock.calls[0][1];
    expect(f.client.setWebhook).toHaveBeenCalledWith('chave@rg.com', url);
    expect(url).toMatch(
      /^https:\/\/api\.x\/v1\/webhooks\/efi-pix\/[A-Za-z0-9_-]{43}\?ignorar=$/,
    );
    expect(url).not.toContain('old-token');
    expect(result).toEqual({
      url: 'https://api.x/v1/webhooks/efi-pix',
      tokenSaved: true,
      registered: true,
      registeredElsewhere: false,
      ready: true,
    });
    expect(JSON.stringify(result)).not.toContain(
      f.settings.efiConfig().webhookToken,
    );
  });

  it('keeps the old token when Efí refuses the address', async () => {
    const f = setup();
    f.client.setWebhook.mockRejectedValueOnce(new Error('refused'));
    await expect(f.service.provision('admin@x.com')).rejects.toThrow('refused');
    expect(f.settings.efiConfig().webhookToken).toBe('old-token');
  });

  it('tells when the key notifies somewhere else', async () => {
    const f = setup();
    f.client.getWebhook.mockResolvedValueOnce('https://other.system/hook');
    expect(await f.service.check()).toMatchObject({
      registered: false,
      registeredElsewhere: true,
      ready: false,
    });
  });

  it('asks for the key and the credentials first', async () => {
    await expect(setup({ pixKey: '' }).service.check()).rejects.toMatchObject({
      response: { code: 'EFI_SETUP_INCOMPLETE' },
    });
    await expect(
      setup({ certificate: null }).service.provision(null),
    ).rejects.toMatchObject({
      response: { code: 'EFI_SETUP_INCOMPLETE' },
    });
  });
});
