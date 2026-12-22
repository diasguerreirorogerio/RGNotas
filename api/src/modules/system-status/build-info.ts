import { hostname } from 'node:os';

/** What this process is running: the build it came from and when it started. */
export interface BuildInfo {
  /** Git commit of the image (APP_COMMIT at build time); null when the build did not record it. */
  commit: string | null;
  /** Newest migration bundled in this build: two processes with the same one run the same schema code. */
  latestMigration: string | null;
  host: string;
  startedAt: string;
}

const STARTED_AT = new Date().toISOString();

export function buildInfo(latestMigration: string | null): BuildInfo {
  const commit = process.env.APP_COMMIT?.trim();
  return {
    commit: commit ? commit.slice(0, 40) : null,
    latestMigration,
    host: hostname(),
    startedAt: STARTED_AT,
  };
}

/** Migration class names end in their timestamp; the newest is the one with the largest. */
export function newestMigration(names: string[]): string | null {
  const stamp = (name: string) => Number(/(\d{13})$/.exec(name)?.[1] ?? 0);
  return names.reduce<string | null>(
    (newest, name) =>
      newest === null || stamp(name) > stamp(newest) ? name : newest,
    null,
  );
}
