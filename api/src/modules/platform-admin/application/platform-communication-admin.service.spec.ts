import { ConflictException } from '@nestjs/common';
import {
  broadcastEmail,
  PlatformCommunicationAdminService,
} from './platform-communication-admin.service';

const actor = { authUserId: 'a-1', email: 'admin@example.com', ipHash: null };

function setup(emails: string[]) {
  const recipients = { list: jest.fn(async () => emails) };
  const email = {
    enqueueNotice: jest.fn(async (_to: string, _email: unknown) => undefined),
  };
  const audit = { insert: jest.fn(async () => ({})) };
  const communication = {
    current: jest.fn(),
    save: jest.fn(async () => ({})),
  };
  const service = new PlatformCommunicationAdminService(
    communication as never,
    recipients as never,
    email as never,
    audit as never,
  );
  return { service, recipients, email, audit, communication };
}

describe('PlatformCommunicationAdminService', () => {
  it('turns blank lines into paragraphs and escapes the text', () => {
    const rendered = broadcastEmail(
      'Novidade',
      'Primeira linha <b>\n\n\nSegunda',
    );
    expect(rendered.subject).toBe('Novidade');
    expect(rendered.text).toBe('Primeira linha <b>\n\nSegunda');
    expect(rendered.html).toContain('Primeira linha &lt;b&gt;');
  });

  it('previews the size of the group', async () => {
    const { service } = setup(['a@x.com', 'b@x.com']);
    await expect(service.preview('paying')).resolves.toEqual({
      recipients: 2,
      tooMany: false,
    });
  });

  it('refuses when the group changed since the preview, and sends nothing', async () => {
    const { service, email, audit } = setup(['a@x.com', 'b@x.com']);
    await expect(
      service.send(actor, {
        segment: 'all',
        subject: 'Oi',
        body: 'Texto do aviso',
        expectedRecipients: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(email.enqueueNotice).not.toHaveBeenCalled();
    expect(audit.insert).not.toHaveBeenCalled();
  });

  it('sends one e-mail per address and records the send', async () => {
    const { service, email, audit } = setup(['a@x.com', 'b@x.com']);
    await expect(
      service.send(actor, {
        segment: 'free',
        subject: 'Oi',
        body: 'Texto do aviso',
        expectedRecipients: 2,
      }),
    ).resolves.toEqual({ sent: 2 });
    expect(email.enqueueNotice.mock.calls.map((c) => c[0])).toEqual([
      'a@x.com',
      'b@x.com',
    ]);
    expect(audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'broadcast_sent',
        reason: 'Oi',
        payload: { segment: 'free', recipients: 2 },
      }),
    );
  });

  it('records a change of the banner or maintenance mode', async () => {
    const { service, audit, communication } = setup([]);
    await service.save(actor, {
      maintenance: { enabled: true, message: 'Volto já' },
    });
    expect(communication.save).toHaveBeenCalledWith(
      { maintenance: { enabled: true, message: 'Volto já' } },
      'admin@example.com',
    );
    expect(audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'communication_changed',
        payload: { maintenance: { enabled: true, message: 'Volto já' } },
      }),
    );
  });
});
