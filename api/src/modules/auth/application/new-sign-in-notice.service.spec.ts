import type { AuthSession } from '../domain/auth-session';
import { NewSignInNoticeService } from './new-sign-in-notice.service';

const CHROME_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const session = (userAgent: string | null): AuthSession =>
  ({
    id: 'new',
    authUserId: 'u1',
    userAgent,
    ipPrefix: '187.12.34.x',
    loginMethod: 'oauth-google',
    createdAt: new Date('2026-03-04T15:30:00Z'),
  }) as AuthSession;

function build(previous: Array<string | null>, email = true) {
  const sessions = {
    recentWebUserAgents: jest.fn().mockResolvedValue(previous),
  };
  const users = {
    findById: jest.fn().mockResolvedValue({ email: 'pessoa@example.com' }),
  };
  const config = {
    get: jest.fn().mockReturnValue('https://app.example.com/app'),
  };
  const mailer = { enqueueNotice: jest.fn().mockResolvedValue(undefined) };
  const service = new NewSignInNoticeService(
    sessions as never,
    users as never,
    config as never,
    email ? (mailer as never) : undefined,
  );
  return { service, sessions, mailer };
}

describe('NewSignInNoticeService', () => {
  it('warns about a browser and system not used in the last 180 days', async () => {
    const { service, sessions, mailer } = build([CHROME_WINDOWS]);
    const now = new Date('2026-03-04T15:30:00Z');
    await expect(service.check(session(SAFARI_IPHONE), now)).resolves.toBe(
      true,
    );
    expect(sessions.recentWebUserAgents).toHaveBeenCalledWith(
      'u1',
      new Date(now.getTime() - 180 * 86_400_000),
      'new',
    );
    const [to, email] = mailer.enqueueNotice.mock.calls[0] as [
      string,
      { subject: string; html: string; text: string },
    ];
    expect(to).toBe('pessoa@example.com');
    expect(email.subject).toContain('Novo acesso');
    expect(email.text).toContain('Safari no iOS');
    expect(email.text).toContain('Google');
    expect(email.text).toContain('187.12.34.x');
    expect(email.text).toContain('04/03/2026 às 12:30');
    expect(email.html).toContain(
      'https://app.example.com/app/settings#sessions',
    );
  });

  it('stays quiet for a known device, even with a newer version', async () => {
    const { service, mailer } = build([
      SAFARI_IPHONE,
      CHROME_WINDOWS.replace('131.0', '120.0'),
    ]);
    await expect(service.check(session(CHROME_WINDOWS))).resolves.toBe(false);
    expect(mailer.enqueueNotice).not.toHaveBeenCalled();
  });

  it('stays quiet while the account only has sessions from before devices were recorded', async () => {
    const { service, mailer } = build([null, null]);
    await expect(service.check(session(CHROME_WINDOWS))).resolves.toBe(false);
    expect(mailer.enqueueNotice).not.toHaveBeenCalled();
  });

  it('warns when the account had no sign-in in the window', async () => {
    const { service } = build([]);
    await expect(service.check(session(CHROME_WINDOWS))).resolves.toBe(true);
  });

  it('never fails the sign-in', async () => {
    const { service, mailer } = build([CHROME_WINDOWS]);
    mailer.enqueueNotice.mockRejectedValue(new Error('queue down'));
    await expect(service.check(session(SAFARI_IPHONE))).resolves.toBe(false);
    await expect(
      build([], false).service.check(session(SAFARI_IPHONE)),
    ).resolves.toBe(false);
  });
});
