import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '@/infra/redis/redis.constants';
import { MillionSendEmailProvider } from '@/infra/external/email/mmsend-email.provider';
import { parsePlatformAdminEmails } from '@/modules/auth/application/platform-admin.policy';
import { HeartbeatService } from './heartbeat.service';
import type { SystemCheck } from './system-status';
import { SystemStatusService } from './system-status.service';
import { describeCheck } from './system-alert.text';

const EVERY_MS = 5 * 60_000;
/** Same problem, at most one e-mail per this window. */
const REPEAT_AFTER_S = 6 * 3600;
const alertKey = (code: string) => `rgnotas:system:alert:${code}`;
const RUN_LOCK = 'rgnotas:system:alert-run';

/**
 * Runs in the API and in the worker, so either one notices the other stopping. A Redis lock makes
 * only one of them check each round, and each problem is e-mailed once (again after 6 h if it
 * persists), plus one e-mail when it is back to normal.
 */
@Injectable()
export class SystemAlertService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(SystemAlertService.name);
  private timer?: NodeJS.Timeout;
  private readonly recipients: string[];
  private readonly enabled: boolean;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly status: SystemStatusService,
    private readonly heartbeat: HeartbeatService,
    private readonly email: MillionSendEmailProvider,
    config: ConfigService,
  ) {
    const own = parsePlatformAdminEmails(
      config.get<string>('SYSTEM_ALERT_EMAILS'),
    );
    this.recipients = [
      ...(own.size
        ? own
        : parsePlatformAdminEmails(
            config.get<string>('PLATFORM_ADMIN_EMAILS'),
          )),
    ];
    this.enabled =
      config.get<string>('SYSTEM_ALERTS') !== 'off' &&
      config.get<string>('NODE_ENV') !== 'test' &&
      this.recipients.length > 0;
  }

  onModuleInit(): void {
    if (!this.enabled) return;
    // First round after the other process had time to send its first heartbeat.
    this.timer = setInterval(() => void this.run(), EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async run(
    now = new Date(),
  ): Promise<{ raised: string[]; cleared: string[] }> {
    const none = { raised: [], cleared: [] };
    try {
      const lock = await this.redis.set(
        RUN_LOCK,
        this.heartbeat.role,
        'EX',
        Math.floor(EVERY_MS / 1000) - 10,
        'NX',
      );
      if (lock !== 'OK') return none;
      const snapshot = await this.status.snapshot(now);
      const raised: SystemCheck[] = [];
      const cleared: SystemCheck[] = [];
      for (const check of snapshot.checks) {
        // A backup never set up shows in the panel only; e-mailing it every 6 h would just be noise.
        if (check.code === 'backup' && check.detail === undefined) continue;
        if (check.code === 'retention') continue;
        const key = alertKey(check.code);
        if (check.level === 'ok') {
          if ((await this.redis.del(key)) > 0) cleared.push(check);
        } else if (
          (await this.redis.set(key, '1', 'EX', REPEAT_AFTER_S, 'NX')) === 'OK'
        ) {
          raised.push(check);
        }
      }
      if (raised.length || cleared.length)
        await this.send(raised, cleared, now);
      return {
        raised: raised.map((c) => c.code),
        cleared: cleared.map((c) => c.code),
      };
    } catch (error) {
      this.logger.warn({
        event: 'system_alert_failed',
        error: error instanceof Error ? error.message : String(error),
      });
      return none;
    }
  }

  private async send(
    raised: SystemCheck[],
    cleared: SystemCheck[],
    now: Date,
  ): Promise<void> {
    const lines = [
      ...raised.map((c) => `⚠ ${describeCheck(c)}`),
      ...cleared.map((c) => `✓ Normalizado: ${describeCheck(c, true)}`),
    ];
    const subject = raised.length
      ? `RG Notas: ${raised.length} problema(s) no sistema`
      : 'RG Notas: sistema normalizado';
    const text = `${lines.join('\n')}\n\nVerificado em ${now.toISOString()}. Detalhes em Admin → Sistema.`;
    const html = `<p>${lines.map(escapeHtml).join('<br>')}</p><p>Verificado em ${now.toISOString()}. Detalhes em Admin → Sistema.</p>`;
    await this.email.send({ to: this.recipients, subject, html, text });
    this.logger.log({
      event: 'system_alert_sent',
      raised: raised.map((c) => c.code),
      cleared: cleared.map((c) => c.code),
    });
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
