/**
 * Env key keeping what DEPLOYMENT_MODE of the .env said, before the mode saved in the admin
 * replaced it at startup (src/boot/stored-deployment-mode.ts). No imports and no side effects:
 * the boot code reads it before anything else loads.
 */
export const ENV_DEPLOYMENT_MODE_KEY = 'RGNOTAS_ENV_DEPLOYMENT_MODE';
