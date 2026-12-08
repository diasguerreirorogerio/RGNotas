import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailService } from '@/modules/email/application/email.service';
import { newSignInEmail } from '@/infra/external/email/email-templates';
import { IAuthSessionRepository } from '../domain/auth-session.repository';
import type { AuthSession } from '../domain/auth-session';
import { deviceKey, deviceLabel } from '../domain/device';
import { AuthUserService } from './auth-user.service';

const DEFAULT_APP_URL = 'https://rgnotas.rgconnect.tech/app';
/** A device seen in this window is known: signing in from it again sends no notice. */
export const KNOWN_DEVICE_DAYS = 180;

/**
 * "Novo acesso à sua conta": an e-mail when someone signs in from a browser and system that the
 * person has not used in the last 180 days. Sessions from before devices were recorded (no user
 * agent) say nothing either way, so an account with only those gets no notice. Best effort:
 * never blocks the sign-in.
 */
@Injectable()
export class NewSignInNoticeService {
  private readonly logger = new Logger(NewSignInNoticeService.name);

  constructor(
    @Inject(IAuthSessionRepository)
    private readonly sessions: IAuthSessionRepository,
    private readonly users: AuthUserService,
    private readonly config: ConfigService,
    @Optional() private readonly email?: EmailService,
  ) {}

  /** True when the e-mail was queued. */
  async check(session: AuthSession, now = new Date()): Promise<boolean> {
    if (!this.email) return false;
    try {
      const since = new Date(now.getTime() - KNOWN_DEVICE_DAYS * 86_400_000);
      const previous = await this.sessions.recentWebUserAgents(
        session.authUserId,
        since,
        session.id,
      );
      const recorded = previous.filter((ua): ua is string => Boolean(ua));
      // Only sessions from before the devices were recorded: nothing to compare with yet.
      if (previous.length > 0 && recorded.length === 0) return false;
      const key = deviceKey(session.userAgent);
      if (recorded.some((ua) => deviceKey(ua) === key)) return false;
      const user = await this.users.findById(session.authUserId);
      if (!user?.email) return false;
      const base = (this.config.get<string>('APP_URL') ?? DEFAULT_APP_URL)
        .replace(/\/+$/, '')
        .replace(/\/app$/, '');
      await this.email.enqueueNotice(
        user.email,
        newSignInEmail({
          device: deviceLabel(session.userAgent),
          method: session.loginMethod ?? null,
          ipPrefix: session.ipPrefix ?? null,
          at: session.createdAt,
          sessionsUrl: `${base}/app/settings#sessions`,
        }),
      );
      return true;
    } catch (error) {
      this.logger.warn({
        event: 'new_sign_in_notice_failed',
        authUserId: session.authUserId,
        error: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }
}
