/**
 * Env key keeping what DEPLOYMENT_MODE of the .env said, before the mode saved in the admin
 * replaced it at startup (src/boot/stored-deployment-mode.ts). This file has no imports and no
 * side effects: the boot code reads it before anything else loads.
 */
export const ENV_DEPLOYMENT_MODE_KEY = 'RGNOTAS_ENV_DEPLOYMENT_MODE';

/**
 * Set at startup when the mode saved in the admin was not applied because this .env cannot start
 * in it: the mode, then the missing keys (names only), e.g. `cloud:STRIPE_SECRET_KEY`. The app
 * keeps the .env mode and does not restart into the saved one in a loop.
 */
export const BLOCKED_DEPLOYMENT_MODE_KEY = 'RGNOTAS_BLOCKED_DEPLOYMENT_MODE';

/** The mode and keys of BLOCKED_DEPLOYMENT_MODE_KEY, or null. */
export function blockedDeploymentMode(
  env: NodeJS.ProcessEnv = process.env,
): { mode: 'cloud' | 'self_hosted'; missing: string[] } | null {
  const [mode, keys = ''] = (env[BLOCKED_DEPLOYMENT_MODE_KEY] ?? '').split(':');
  if (mode !== 'cloud' && mode !== 'self_hosted') return null;
  return { mode, missing: keys.split(',').filter(Boolean) };
}
