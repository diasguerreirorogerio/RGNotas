import { createHash } from 'node:crypto';

/**
 * Money that came into the account, read from a bank statement export (OFX, or the CSV of Nubank
 * and most banks). Only credits are kept: they are what can settle a static Pix.
 */
export interface StatementCredit {
  /** The bank's id for the entry (OFX FITID, CSV "Identificador"), or a hash of the line. */
  ref: string;
  /** Day of the entry, YYYY-MM-DD, as the bank printed it. */
  date: string;
  amountCents: number;
  description: string;
}

export class StatementFormatError extends Error {}

const MAX_ENTRIES = 5000;

export function parseBankStatement(content: string): StatementCredit[] {
  const text = content.replace(/^\uFEFF/, '');
  const credits = /<OFX>|OFXHEADER/i.test(text)
    ? parseOfx(text)
    : parseCsv(text);
  return credits.slice(0, MAX_ENTRIES);
}

/** "1.234,56", "1234.56", "49,87", "R$ 10,00", "-3.50" → cents (null when unreadable). */
export function parseAmountCents(raw: string): number | null {
  let value = raw.replace(/R\$|\s/g, '');
  if (!value) return null;
  const negative = value.startsWith('-') || /^\(.*\)$/.test(value);
  value = value.replace(/[-+()]/g, '');
  const lastComma = value.lastIndexOf(',');
  const lastDot = value.lastIndexOf('.');
  if (lastComma > lastDot) value = value.replace(/\./g, '').replace(',', '.');
  else value = value.replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return null;
  const cents = Math.round(Number(value) * 100);
  return negative ? -cents : cents;
}

/** "03/12/2026", "2026-12-03", "20261203..." → "2026-12-03" (null when unreadable). */
export function parseStatementDate(raw: string): string | null {
  const value = raw.trim();
  let m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(value);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{4})(\d{2})(\d{2})/.exec(value);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

const lineRef = (line: string) =>
  'h' + createHash('sha256').update(line).digest('hex').slice(0, 24);

/** The value after `<TAG>` up to the next tag or line end (OFX 1.x leaves tags open). */
function ofxTag(block: string, tag: string): string {
  // Tags are upper case in the standard; some banks write them in lower case.
  let open = `<${tag}>`;
  let at = block.indexOf(open);
  if (at < 0) {
    open = open.toLowerCase();
    at = block.indexOf(open);
  }
  if (at < 0) return '';
  const rest = block.slice(at + open.length);
  const end = rest.search(/[<\r\n]/);
  return (end < 0 ? rest : rest.slice(0, end)).trim();
}

function parseOfx(text: string): StatementCredit[] {
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  const credits: StatementCredit[] = [];
  for (const raw of blocks) {
    const block = raw.split(/<\/STMTTRN>/i)[0];
    const amountCents = parseAmountCents(ofxTag(block, 'TRNAMT'));
    const date = parseStatementDate(ofxTag(block, 'DTPOSTED'));
    if (amountCents === null || amountCents <= 0 || !date) continue;
    const description = [ofxTag(block, 'NAME'), ofxTag(block, 'MEMO')]
      .filter(Boolean)
      .join(' · ');
    credits.push({
      ref: ofxTag(block, 'FITID') || lineRef(block),
      date,
      amountCents,
      description,
    });
  }
  return credits;
}

function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

const plain = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

function column(headers: string[], names: string[]): number {
  return headers.findIndex((h) => names.some((n) => plain(h).startsWith(n)));
}

function parseCsv(text: string): StatementCredit[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) throw new StatementFormatError('empty');
  const first = lines[0];
  const sep =
    (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0)
      ? ';'
      : ',';
  const headers = splitCsvLine(first, sep);
  const dateCol = column(headers, ['data', 'date']);
  const amountCol = column(headers, ['valor', 'amount', 'value', 'quantia']);
  const idCol = column(headers, ['identificador', 'id', 'fitid']);
  const descCol = column(headers, [
    'descricao',
    'description',
    'historico',
    'detalhe',
    'memo',
  ]);
  if (dateCol < 0 || amountCol < 0) throw new StatementFormatError('columns');
  const credits: StatementCredit[] = [];
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line, sep);
    const amountCents = parseAmountCents(cells[amountCol] ?? '');
    const date = parseStatementDate(cells[dateCol] ?? '');
    if (amountCents === null || amountCents <= 0 || !date) continue;
    credits.push({
      ref: (idCol >= 0 && cells[idCol]) || lineRef(line),
      date,
      amountCents,
      description: descCol >= 0 ? (cells[descCol] ?? '') : '',
    });
  }
  return credits;
}

/** A static Pix waiting for its money, as the matcher needs it. */
export interface PendingPixKeyPayment {
  id: string;
  txid: string;
  amountCents: number;
  createdAt: Date;
}

export type StatementMatch =
  | {
      paymentId: string;
      status: 'matched';
      credit: StatementCredit;
      byTxid: boolean;
    }
  | { paymentId: string; status: 'ambiguous'; credits: StatementCredit[] };

const DAY_MS = 86_400_000;
/** A payment can show up from the day before it was created (time zones) to this many days after. */
export const MATCH_WINDOW_DAYS = 30;

/**
 * Pairs credits with waiting payments: same amount in cents, inside the date window. The txid in the
 * entry text wins; otherwise one credit for one payment, and anything doubtful is left to the admin.
 */
export function matchStatement(
  credits: StatementCredit[],
  pending: PendingPixKeyPayment[],
  usedRefs: ReadonlySet<string>,
): StatementMatch[] {
  const fresh = credits.filter((c) => !usedRefs.has(c.ref));
  const candidates = new Map<string, StatementCredit[]>();
  for (const p of pending) {
    const from = new Date(p.createdAt.getTime() - DAY_MS)
      .toISOString()
      .slice(0, 10);
    const to = new Date(p.createdAt.getTime() + MATCH_WINDOW_DAYS * DAY_MS)
      .toISOString()
      .slice(0, 10);
    const list = fresh.filter(
      (c) => c.amountCents === p.amountCents && c.date >= from && c.date <= to,
    );
    const byTxid = list.filter((c) =>
      c.description.toUpperCase().includes(p.txid.toUpperCase()),
    );
    candidates.set(p.id, byTxid.length === 1 ? byTxid : list);
  }
  const claims = new Map<string, number>();
  for (const list of candidates.values())
    if (list.length === 1)
      claims.set(list[0].ref, (claims.get(list[0].ref) ?? 0) + 1);
  const out: StatementMatch[] = [];
  for (const p of pending) {
    const list = candidates.get(p.id) ?? [];
    if (list.length === 0) continue;
    if (list.length === 1 && claims.get(list[0].ref) === 1)
      out.push({
        paymentId: p.id,
        status: 'matched',
        credit: list[0],
        byTxid: list[0].description
          .toUpperCase()
          .includes(p.txid.toUpperCase()),
      });
    else out.push({ paymentId: p.id, status: 'ambiguous', credits: list });
  }
  return out;
}
