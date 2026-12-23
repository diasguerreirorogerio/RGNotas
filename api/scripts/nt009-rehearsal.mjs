// Ensaio do layout novo da NFS-e (NT 009, `nt009-r1`) na Produção Restrita, pela API pública:
// emite uma nota de R$ 1,00, espera a autorização, confere o XML e o PDF (DANFSe), consulta
// a nota de novo e cancela. Imprime um checklist; termina com código 1 se algum passo falhar.
//
//   RGNOTAS_API_KEY=rgnotas_test_... RGNOTAS_COMPANY_ID=<uuid> node scripts/nt009-rehearsal.mjs
//
// Antes: a API precisa estar com FISCAL_DPS_LAYOUT=nt009-r1 (ou auto depois do corte) e a empresa
// pronta para emitir em teste (certificado A1 enviado). Só aceita chave de teste: nunca emite em
// produção. Variáveis opcionais: RGNOTAS_API_BASE_URL (padrão http://localhost:3000/v1),
// RGNOTAS_SERVICE_CODE (código de tributação nacional, padrão o da empresa),
// RGNOTAS_REHEARSAL_TIMEOUT_SECONDS (padrão 120), RGNOTAS_REHEARSAL_OUT (pasta para guardar
// o XML e o PDF; padrão nenhuma). Nenhuma chave é gravada em disco.
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const apiKey = process.env.RGNOTAS_API_KEY?.trim() ?? '';
if (!/^rgnotas_test_[a-f0-9]{40}$/.test(apiKey))
  throw new Error('Defina RGNOTAS_API_KEY com uma chave rgnotas_test_ válida (nunca de produção).');
const companyId = process.env.RGNOTAS_COMPANY_ID?.trim() ?? '';
if (!/^[0-9a-f-]{36}$/i.test(companyId)) throw new Error('Defina RGNOTAS_COMPANY_ID com o id da empresa.');
const base = (process.env.RGNOTAS_API_BASE_URL ?? 'http://localhost:3000/v1').replace(/\/+$/, '');
const timeoutMs = Number(process.env.RGNOTAS_REHEARSAL_TIMEOUT_SECONDS ?? 120) * 1000;
const outDir = process.env.RGNOTAS_REHEARSAL_OUT ? resolve(process.env.RGNOTAS_REHEARSAL_OUT) : null;
const serviceCode = process.env.RGNOTAS_SERVICE_CODE?.trim();

const redact = (text) => String(text).replaceAll(apiKey, '[REDACTED]');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const step = (name, ok, note = '') => {
  results.push({ name, ok, note });
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${name}${note ? ` — ${redact(note)}` : ''}`);
  return ok;
};

async function api(method, path, { json, headers = {}, raw = false } = {}) {
  const response = await fetch(`${base}/${path}`, {
    method,
    headers: { 'x-api-key': apiKey, ...(json ? { 'content-type': 'application/json' } : {}), ...headers },
    body: json ? JSON.stringify(json) : undefined,
  });
  if (raw) return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()), type: response.headers.get('content-type') ?? '' };
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 300) }; }
  return { status: response.status, body };
}

async function waitFor(id, finals) {
  const deadline = Date.now() + timeoutMs;
  let last = {};
  while (Date.now() < deadline) {
    const got = await api('GET', `invoices/${id}`);
    last = got.body.data ?? {};
    if (finals.includes(last.status)) return last;
    await sleep(2000);
  }
  return { ...last, status: `${last.status ?? '?'} (tempo esgotado)` };
}

const finish = () => {
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passos ok.${failed ? ' Veja docs/fiscal/nt-009-prontidao.md antes de virar o layout em produção.' : ''}`);
  process.exit(failed ? 1 : 0);
};

const today = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const sent = await api('POST', 'invoices', {
  headers: { 'idempotency-key': `nt009-${randomUUID()}` },
  json: {
    companyId,
    externalId: `nt009-ensaio-${Date.now()}`,
    customer: { name: 'Cliente Pessoa Física Teste', taxId: '52998224725' },
    service: { description: 'Ensaio do layout NT 009 na Produção Restrita', ...(serviceCode ? { code: serviceCode } : {}) },
    amount: 1,
    competenceDate: today,
    options: { email: { send: false } },
  },
});
const id = sent.body.data?.id;
if (!step('1. enviar a nota', sent.status === 202 && id, `HTTP ${sent.status} ${sent.body.code ?? ''}`)) finish();

const done = await waitFor(id, ['authorized', 'rejected', 'failed', 'manual_review', 'reconciliation_required']);
if (!step('2. autorizada pela Sefin', done.status === 'authorized', `${done.status}${done.lastErrorCode ? ` ${done.lastErrorCode}: ${done.lastErrorMessage ?? ''}` : ''}`)) finish();
const key = done.accessKey ?? "";
step('3. chave de acesso com 50 posições', typeof key === 'string' && key.length === 50, key);

const xml = await api('GET', `invoices/${id}/xml`, { raw: true });
const xmlText = xml.bytes?.toString('utf8') ?? '';
step('4. XML da NFS-e baixado', xml.status === 200 && xmlText.includes('<NFSe'), `HTTP ${xml.status}, ${xml.bytes?.length ?? 0} bytes`);
const version = /<infDPS[^>]*\bversao="([^"]+)"|<DPS[^>]*\bversao="([^"]+)"/.exec(xmlText);
step('5. DPS no layout esperado', Boolean(version), `versao=${version?.[1] ?? version?.[2] ?? '?'}`);
step('6. grupo IBS/CBS presente', /<IBSCBS\b/.test(xmlText), /<IBSCBS\b/.test(xmlText) ? '' : 'sem <IBSCBS> no XML');

const pdf = await api('GET', `invoices/${id}/pdf`, { raw: true });
step('7. DANFSe (PDF) gerado', pdf.status === 200 && pdf.bytes?.subarray(0, 4).toString() === '%PDF', `HTTP ${pdf.status}, ${pdf.bytes?.length ?? 0} bytes`);

const again = await api('GET', `invoices/${id}`);
step('8. consulta devolve a mesma nota', again.status === 200 && again.body.data?.status === 'authorized', `HTTP ${again.status} ${again.body.data?.status ?? ''}`);

if (outDir) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `${id}.xml`), xml.bytes ?? '');
  writeFileSync(join(outDir, `${id}.pdf`), pdf.bytes ?? '');
  console.log(`XML e PDF em ${outDir}`);
}

const cancel = await api('POST', `invoices/${id}/cancel`, { json: { reason: 'issue_error', description: 'Ensaio do layout NT 009' } });
if (step('9. pedido de cancelamento aceito', [200, 202].includes(cancel.status), `HTTP ${cancel.status} ${cancel.body.code ?? ''}`)) {
  const cancelled = await waitFor(id, ['cancelled', 'authorized', 'manual_review']);
  step('10. cancelada na Sefin', cancelled.status === 'cancelled', cancelled.status);
}
finish();
