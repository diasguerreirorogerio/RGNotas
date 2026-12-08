import type { Request } from 'express';
import { resolveClientIp } from '@/shared/http/client-ip';
import type { LoginDevice } from '../domain/device';

/** The browser and IP of a sign-in request (the web proxy forwards both). */
export function loginDevice(req: Request): LoginDevice {
  const headers = req.headers as Record<string, string | string[] | undefined>;
  const header = headers['user-agent'];
  return {
    userAgent: (Array.isArray(header) ? header[0] : header) ?? null,
    ip: resolveClientIp(req) ?? null,
  };
}
