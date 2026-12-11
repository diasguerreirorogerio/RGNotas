import { EfiWebhookController } from './efi-webhook.controller';

const build = (token: string) => {
  const payments = { handleNotification: jest.fn(async () => undefined) };
  const settings = { efiConfig: () => ({ webhookToken: token }) };
  return {
    payments,
    controller: new EfiWebhookController(payments as never, settings as never),
  };
};

describe('EfiWebhookController', () => {
  it('passes the notification on with the right token, including the empty test Efí sends', async () => {
    const f = build('secret-token');
    const body = { pix: [{ txid: 'abc' }] };
    await expect(f.controller.receive('secret-token', body)).resolves.toEqual({
      received: true,
    });
    await f.controller.receive('secret-token', undefined as never);
    expect(f.payments.handleNotification).toHaveBeenNthCalledWith(1, body);
    expect(f.payments.handleNotification).toHaveBeenNthCalledWith(2, {});
  });

  it('refuses a wrong token, and every token while none is saved', async () => {
    await expect(
      build('secret-token').controller.receive('other', {}),
    ).rejects.toMatchObject({
      status: 401,
    });
    const empty = build('');
    await expect(empty.controller.receive('', {})).rejects.toMatchObject({
      status: 401,
    });
    expect(empty.payments.handleNotification).not.toHaveBeenCalled();
  });
});
