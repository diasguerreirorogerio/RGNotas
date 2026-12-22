import type { BuildInfo } from './build-info';

export type ProcessRole = 'api' | 'worker';

/** Redis key each process refreshes every 30 s: the other one reads it to know it is alive. */
export const heartbeatKey = (role: ProcessRole) =>
  `rgnotas:system:heartbeat:${role}`;
/** Older than this, the process is treated as stopped. */
export const HEARTBEAT_STALE_AFTER_MS = 3 * 60_000;
export const HEARTBEAT_EVERY_MS = 30_000;

export interface Heartbeat extends BuildInfo {
  role: ProcessRole;
  at: string;
}

export function parseHeartbeat(raw: string | null): Heartbeat | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Heartbeat>;
    return typeof value.at === 'string' && typeof value.role === 'string'
      ? (value as Heartbeat)
      : null;
  } catch {
    return null;
  }
}

export function isAlive(beat: Heartbeat | null, now: Date): boolean {
  return (
    beat !== null &&
    now.getTime() - Date.parse(beat.at) <= HEARTBEAT_STALE_AFTER_MS
  );
}
