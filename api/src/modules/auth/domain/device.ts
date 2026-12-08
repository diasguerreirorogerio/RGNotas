import { isIP } from 'node:net';

export type DeviceInfo = {
  browser: string | null;
  os: string | null;
  mobile: boolean;
};

/** What a sign-in brings about the device: the request's user agent and IP. */
export type LoginDevice = { userAgent: string | null; ip: string | null };

const BROWSERS: [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\bOPR\/|\bOpera\b/, 'Opera'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\bFirefox\/|\bFxiOS\//, 'Firefox'],
  [/\bCriOS\/|\bChrome\//, 'Chrome'],
  [/\bVersion\/[\d.]+.*\bSafari\//, 'Safari'],
];

const SYSTEMS: [RegExp, string][] = [
  [/\biPhone\b|\biPad\b|\biPod\b/, 'iOS'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
  [/\bLinux\b/, 'Linux'],
];

/** Browser and system names from a user agent, enough to tell devices apart in a list. */
export function parseUserAgent(
  userAgent: string | null | undefined,
): DeviceInfo {
  const ua = userAgent ?? '';
  const browser = BROWSERS.find(([pattern]) => pattern.test(ua))?.[1] ?? null;
  const os = SYSTEMS.find(([pattern]) => pattern.test(ua))?.[1] ?? null;
  return {
    browser,
    os,
    mobile: /\bMobi|\biPhone\b|\bAndroid\b.*\bMobile\b/.test(ua),
  };
}

/** "Chrome no Windows" for the comparison of the new sign-in notice; the version does not count. */
export function deviceKey(userAgent: string | null | undefined): string {
  const { browser, os } = parseUserAgent(userAgent);
  return `${browser ?? '?'}|${os ?? '?'}`;
}

/** A readable device name for e-mails: "Chrome no Windows". */
export function deviceLabel(userAgent: string | null | undefined): string {
  const { browser, os } = parseUserAgent(userAgent);
  if (browser && os) return `${browser} no ${os}`;
  return browser ?? os ?? 'Navegador desconhecido';
}

/** Keeps only the start of a user agent we store (the column holds 400 characters). */
export function clipUserAgent(
  userAgent: string | null | undefined,
): string | null {
  // eslint-disable-next-line no-control-regex -- strips control characters on purpose
  const value = userAgent?.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return value ? value.slice(0, 400) : null;
}

/**
 * The network of an IP, never the address itself: IPv4 keeps 3 blocks ("187.12.34.x"),
 * IPv6 keeps 3 groups ("2804:14c:65a1::"). Null for anything that is not an IP.
 */
export function ipPrefix(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const value = ip.trim().replace(/^::ffff:/i, '');
  const version = isIP(value);
  if (version === 4) return `${value.split('.').slice(0, 3).join('.')}.x`;
  if (version !== 6) return null;
  const [head] = value.split('::');
  const groups = value.includes('::')
    ? head.split(':').filter(Boolean)
    : value.split(':');
  const kept = [...groups, '0', '0', '0']
    .slice(0, 3)
    .map((group) => group.toLowerCase());
  return `${kept.join(':')}::`;
}
