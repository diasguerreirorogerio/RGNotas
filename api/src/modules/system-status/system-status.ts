import type { BuildInfo } from './build-info';
import type { Heartbeat } from './heartbeat';

export type CheckLevel = 'ok' | 'warning' | 'error';

/** One line of Admin → Sistema; `code` picks the text in the panel and in the alert e-mail. */
export interface SystemCheck {
  code:
    | 'api'
    | 'worker'
    | 'same_build'
    | 'migrations'
    | 'outbox_stuck'
    | 'outbox_dead'
    | 'rtc'
    | 'fiscal_portal'
    | 'backup';
  level: CheckLevel;
  /** Numbers or names that go with the text (count, minutes, authority…). */
  detail?: string;
}

export interface SystemStatus {
  checkedAt: string;
  level: CheckLevel;
  api: Heartbeat | null;
  worker: Heartbeat | null;
  self: BuildInfo;
  appliedMigration: string | null;
  checks: SystemCheck[];
}

export function worstLevel(checks: SystemCheck[]): CheckLevel {
  if (checks.some((c) => c.level === 'error')) return 'error';
  if (checks.some((c) => c.level === 'warning')) return 'warning';
  return 'ok';
}

const stamp = (name: string | null) =>
  Number(/(\d{13})$/.exec(name ?? '')?.[1] ?? 0);

/** The build has a migration newer than the newest one applied to the database. */
export function migrationsPending(
  bundled: string | null,
  applied: string | null,
): boolean {
  return bundled !== null && stamp(bundled) > stamp(applied);
}

/** Builds a check; `detail` is left out when there is none. */
export function check(
  code: SystemCheck['code'],
  level: CheckLevel,
  detail?: string,
): SystemCheck {
  return detail === undefined ? { code, level } : { code, level, detail };
}

/** Redis key the backup script (deploy/scripts/backup.sh) sets after each full success. */
export const BACKUP_LAST_KEY = 'rgnotas:system:backup-last';
/** A daily backup older than this missed at least one night. */
export const BACKUP_STALE_AFTER_MS = 36 * 3600_000;

/** No backup ever reported: a warning shown in the panel, never e-mailed. Too old: an error. */
export function backupCheck(last: string | null, now: Date): SystemCheck {
  const at = last ? Date.parse(last) : NaN;
  if (Number.isNaN(at)) return check('backup', 'warning');
  return check(
    'backup',
    now.getTime() - at > BACKUP_STALE_AFTER_MS ? 'error' : 'ok',
    new Date(at).toISOString(),
  );
}
