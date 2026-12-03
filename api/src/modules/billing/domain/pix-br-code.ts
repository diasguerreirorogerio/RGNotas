import { randomBytes } from 'node:crypto';

/**
 * Static Pix BR Code (EMV QR "copia e cola") for a key at any bank, Nubank included. It names the
 * amount and an identifier (txid), but no provider tells us it was paid: the platform admin
 * confirms it by hand or by importing the bank statement.
 */
export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'evp';

export interface NormalizedPixKey {
  key: string;
  type: PixKeyType;
}

const EVP = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The key as the Pix directory stores it, or null when it is none of the five kinds. */
export function normalizePixKey(raw: string): NormalizedPixKey | null {
  const value = raw.trim();
  if (!value || value.length > 77) return null;
  if (EVP.test(value.toLowerCase()))
    return { key: value.toLowerCase(), type: 'evp' };
  if (value.includes('@'))
    return EMAIL.test(value)
      ? { key: value.toLowerCase(), type: 'email' }
      : null;
  if (value.startsWith('+')) {
    const digits = value.slice(1).replace(/[\s()-]/g, '');
    return /^55\d{10,11}$/.test(digits)
      ? { key: `+${digits}`, type: 'phone' }
      : null;
  }
  if (!/^[\d.\-/\s]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length === 11) return { key: digits, type: 'cpf' };
  if (digits.length === 14) return { key: digits, type: 'cnpj' };
  return null;
}

/** Name and city in the QR: no accents, only letters, digits and spaces, cut to the limit. */
export function pixText(value: string, max: number): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
}

const TXID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A short identifier the payer may see in the bank app (letters and digits only, as the BR Code allows). */
export function newPixTxid(length = 12): string {
  const bytes = randomBytes(length);
  let out = '';
  for (const byte of bytes) out += TXID_ALPHABET[byte % TXID_ALPHABET.length];
  return out;
}

const field = (id: string, value: string) =>
  `${id}${String(value.length).padStart(2, '0')}${value}`;

/** CRC16-CCITT (polynomial 0x1021, initial 0xFFFF), as the BR Code standard asks. */
export function crc16(payload: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(payload, 'utf8')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++)
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface StaticBrCodeInput {
  key: string;
  name: string;
  city: string;
  /** Null leaves the amount for the payer to type. */
  amountCents: number | null;
  /** Letters and digits, up to 25; `***` when there is none. */
  txid: string;
}

export function buildStaticBrCode(input: StaticBrCodeInput): string {
  const txid = input.txid === '***' ? '***' : input.txid;
  if (txid !== '***' && !/^[A-Za-z0-9]{1,25}$/.test(txid))
    throw new Error('Invalid Pix txid');
  const name = pixText(input.name, 25);
  const city = pixText(input.city, 15);
  if (!name || !city)
    throw new Error('Pix receiver name and city are required');
  const account = field('00', 'br.gov.bcb.pix') + field('01', input.key);
  const amount =
    input.amountCents === null
      ? ''
      : field('54', (input.amountCents / 100).toFixed(2));
  const payload =
    field('00', '01') +
    field('26', account) +
    field('52', '0000') +
    field('53', '986') +
    amount +
    field('58', 'BR') +
    field('59', name) +
    field('60', city) +
    field('62', field('05', txid)) +
    '6304';
  return payload + crc16(payload);
}
