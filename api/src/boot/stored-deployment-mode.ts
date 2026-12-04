/**
 * Imported first by the API and worker entry points: the mode chosen in Admin → Cobrança wins
 * over DEPLOYMENT_MODE of the .env. It must be in process.env before any module is evaluated,
 * because the choice of controllers and providers is made at import (IS_SELF_HOSTED), so the
 * database is read synchronously, by a short child process.
 */
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ENV_DEPLOYMENT_MODE_KEY } from '../shared/deployment-mode-env';

export type StoredModeReader = () => string;

function readWithChildProcess(): string {
  const script = join(__dirname, 'read-stored-deployment-mode.js');
  // Running from TypeScript sources (no build): nothing to read, the .env decides.
  if (!existsSync(script)) return '';
  return execFileSync(process.execPath, [script], {
    env: process.env,
    timeout: 15_000,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function applyStoredDeploymentMode(
  env: NodeJS.ProcessEnv = process.env,
  read: StoredModeReader = readWithChildProcess,
): void {
  if (env.NODE_ENV === 'test' || !env.DATABASE_URL) return;
  env[ENV_DEPLOYMENT_MODE_KEY] ??= env.DEPLOYMENT_MODE ?? 'cloud';
  let stored: string;
  try {
    stored = read().trim();
  } catch (error) {
    // The database is not reachable yet: start with the .env mode; the running app checks the
    // saved mode again and restarts if it differs.
    process.stderr.write(
      `${JSON.stringify({
        event: 'stored_deployment_mode_unreadable',
        error: error instanceof Error ? error.message : String(error),
      })}\n`,
    );
    return;
  }
  if (stored === 'cloud' || stored === 'self_hosted')
    env.DEPLOYMENT_MODE = stored;
}

applyStoredDeploymentMode();
