import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  looksLikeRecoveryCode,
  matchTotp,
  otpauthUrl,
  totpCode,
  totpStep,
} from './totp';

// RFC 6238 appendix B, SHA-1 key "12345678901234567890" (last 6 of the 8 digits).
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));
const at = (seconds: number) => new Date(seconds * 1000);

describe('totp', () => {
  it('matches the RFC 6238 test vectors', () => {
    expect(totpCode(RFC_SECRET, totpStep(at(59)))).toBe('287082');
    expect(totpCode(RFC_SECRET, totpStep(at(1111111109)))).toBe('081804');
    expect(totpCode(RFC_SECRET, totpStep(at(1234567890)))).toBe('005924');
    expect(totpCode(RFC_SECRET, totpStep(at(2000000000)))).toBe('279037');
  });

  it('round-trips base32 and makes 160-bit secrets', () => {
    const bytes = Buffer.from('hello two factor');
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
    expect(base32Decode('jbsw y3dp-ehpk 3pxp')).toEqual(
      base32Decode('JBSWY3DPEHPK3PXP'),
    );
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
  });

  it('accepts one step of drift, never a used step and never junk', () => {
    const now = at(1111111109);
    const step = totpStep(now);
    const previous = totpCode(RFC_SECRET, step - 1);
    const next = totpCode(RFC_SECRET, step + 1);
    expect(matchTotp(RFC_SECRET, '081804', now, null)).toBe(step);
    expect(matchTotp(RFC_SECRET, previous, now, null)).toBe(step - 1);
    expect(matchTotp(RFC_SECRET, next, now, null)).toBe(step + 1);
    expect(
      matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), now, null),
    ).toBeNull();
    expect(matchTotp(RFC_SECRET, '081804', now, step)).toBeNull();
    expect(matchTotp(RFC_SECRET, previous, now, step - 1)).toBeNull();
    expect(matchTotp(RFC_SECRET, '08180', now, null)).toBeNull();
    expect(matchTotp(RFC_SECRET, 'abcdef', now, null)).toBeNull();
  });

  it('builds the otpauth link the apps read', () => {
    const link = otpauthUrl('RGNotas', 'ana@example.com', 'JBSWY3DP');
    expect(link.startsWith('otpauth://totp/RGNotas%3Aana%40example.com?')).toBe(
      true,
    );
    const url = new URL(link);
    expect(url.searchParams.get('secret')).toBe('JBSWY3DP');
    expect(url.searchParams.get('issuer')).toBe('RGNotas');
    expect(url.searchParams.get('digits')).toBe('6');
    expect(url.searchParams.get('period')).toBe('30');
  });

  it('makes 10 distinct recovery codes, hashed without case or dash', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
      expect(looksLikeRecoveryCode(code)).toBe(true);
    }
    expect(hashRecoveryCode('abcde-fghjk')).toBe(
      hashRecoveryCode('ABCDEFGHJK'),
    );
    expect(looksLikeRecoveryCode('123456')).toBe(false);
  });
});
