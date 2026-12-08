import {
  clipUserAgent,
  deviceKey,
  deviceLabel,
  ipPrefix,
  parseUserAgent,
} from './device';

const CHROME_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EDGE =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const FIREFOX_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:132.0) Gecko/20100101 Firefox/132.0';
const CHROME_ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

describe('device', () => {
  it('names the common browsers and systems', () => {
    expect(parseUserAgent(CHROME_WINDOWS)).toEqual({
      browser: 'Chrome',
      os: 'Windows',
      mobile: false,
    });
    expect(parseUserAgent(EDGE).browser).toBe('Edge');
    expect(parseUserAgent(SAFARI_IPHONE)).toEqual({
      browser: 'Safari',
      os: 'iOS',
      mobile: true,
    });
    expect(parseUserAgent(FIREFOX_MAC)).toEqual({
      browser: 'Firefox',
      os: 'macOS',
      mobile: false,
    });
    expect(parseUserAgent(CHROME_ANDROID)).toEqual({
      browser: 'Chrome',
      os: 'Android',
      mobile: true,
    });
    expect(parseUserAgent(null)).toEqual({
      browser: null,
      os: null,
      mobile: false,
    });
  });

  it('ignores versions when comparing devices', () => {
    expect(deviceKey(CHROME_WINDOWS)).toBe(
      deviceKey(CHROME_WINDOWS.replace('131.0', '132.0')),
    );
    expect(deviceKey(CHROME_WINDOWS)).not.toBe(deviceKey(EDGE));
    expect(deviceLabel(SAFARI_IPHONE)).toBe('Safari no iOS');
    expect(deviceLabel('curl/8')).toBe('Navegador desconhecido');
  });

  it('keeps only the network of an IP', () => {
    expect(ipPrefix('187.12.34.56')).toBe('187.12.34.x');
    expect(ipPrefix('::ffff:10.1.2.3')).toBe('10.1.2.x');
    expect(ipPrefix('2804:14c:65a1:4000::1')).toBe('2804:14c:65a1::');
    expect(ipPrefix('2804::1')).toBe('2804:0:0::');
    expect(ipPrefix('2804:14C:65A1:4000:1:2:3:4')).toBe('2804:14c:65a1::');
    expect(ipPrefix('not-an-ip')).toBeNull();
    expect(ipPrefix(undefined)).toBeNull();
  });

  it('clips and cleans the stored user agent', () => {
    expect(clipUserAgent('  a\u0000b  ')).toBe('ab');
    expect(clipUserAgent('x'.repeat(500))).toHaveLength(400);
    expect(clipUserAgent('')).toBeNull();
  });
});
