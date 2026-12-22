import type { PortalPage } from '../customer-portal.service';

const escape = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Only https (or http on a local address) links go in an href; anything else is left out. */
const safeUrl = (value: string | null): string | null => {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ||
      (url.protocol === 'http:' &&
        /^(localhost|127\.0\.0\.1)$/.test(url.hostname))
      ? url.toString()
      : null;
  } catch {
    return null;
  }
};

const money = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    cents / 100,
  );
const day = (date: Date | null) =>
  date
    ? new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        dateStyle: 'short',
      }).format(date)
    : '-';
const isoDay = (iso: string) => iso.split('-').reverse().join('/');
const KIND: Record<string, string> = {
  nfse: 'NFS-e',
  nfe: 'NF-e',
  nfce: 'NFC-e',
};

/** No scripts, no outside resources: everything the page needs is inline. */
export const CUSTOMER_PAGE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const STYLE = `body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;background:#f6f7f9;color:#1d2330}
main{max-width:760px;margin:0 auto;padding:24px 16px}h1{font-size:20px;margin:0 0 4px}p{margin:4px 0;color:#4a5263}
section{background:#fff;border:1px solid #e3e6ec;border-radius:12px;padding:16px;margin-top:16px}h2{font-size:16px;margin:0 0 12px}
table{width:100%;border-collapse:collapse;font-size:14px}td,th{text-align:left;padding:8px 4px;border-top:1px solid #eef0f4;vertical-align:top}
th{color:#6b7385;font-weight:500;border-top:0}.r{text-align:right}a{color:#2453d6}.muted{color:#8a91a1;font-size:13px}
.code{font-family:ui-monospace,monospace;font-size:12px;word-break:break-all;background:#f3f5f8;padding:6px;border-radius:6px;display:block;margin-top:4px}
.tag{font-size:12px;color:#b4232a}.banner{background:#fff6db;border:1px solid #f1d98b;border-radius:8px;padding:8px 12px;margin-top:12px;font-size:14px}`;

/** The page of the customer, in Portuguese (the customers of a Brazilian company). */
export function renderCustomerPage(page: PortalPage): string {
  const docs = page.documents.length
    ? `<table><thead><tr><th>Nota</th><th>Emissão</th><th class="r">Valor</th><th>Arquivos</th></tr></thead><tbody>${page.documents
        .map(
          (d) =>
            `<tr><td>${KIND[d.kind]} ${d.number ? `nº ${escape(d.number)}` : ''}${d.status === 'cancelled' ? ' <span class="tag">cancelada</span>' : ''}</td><td>${day(d.issuedAt)}</td><td class="r">${money(d.amountCents)}</td><td><a href="${escape(d.pdf)}" rel="noreferrer">PDF</a> · <a href="${escape(d.xml)}" rel="noreferrer">XML</a></td></tr>`,
        )
        .join('')}</tbody></table>`
    : '<p>Nenhuma nota emitida para você nos últimos 24 meses.</p>';
  const open = page.receivables
    .map((r) => {
      const pix = safeUrl(r.pixPaymentLink);
      const billet = safeUrl(r.billetLink);
      return `<tr><td>${KIND[r.documentType] ?? ''} ${r.documentNumber ? `nº ${escape(r.documentNumber)}` : ''}<br><span class="muted">vence em ${isoDay(r.dueDate)}</span>${
        r.pixBrCode
          ? `<span class="muted">Pix copia e cola:</span><span class="code">${escape(r.pixBrCode)}</span>`
          : ''
      }${r.billetBarcode ? `<span class="muted">Linha digitável do boleto:</span><span class="code">${escape(r.billetBarcode)}</span>` : ''}</td><td class="r">${money(r.amountCents)}${
        pix
          ? `<br><a href="${escape(pix)}" rel="noreferrer">Pagar com Pix</a>`
          : ''
      }${billet ? `<br><a href="${escape(billet)}" rel="noreferrer">Ver boleto</a>` : ''}</td></tr>`;
    })
    .join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Suas notas – ${escape(page.companyName)}</title><style>${STYLE}</style></head><body><main>
<h1>${escape(page.companyName)}</h1><p>${page.customerName ? `Notas fiscais de ${escape(page.customerName)}` : 'Suas notas fiscais'}</p>
${page.environment === 'test' ? '<p class="banner">Ambiente de teste: estas notas não têm valor fiscal.</p>' : ''}
${open ? `<section><h2>Em aberto</h2><table><tbody>${open}</tbody></table></section>` : ''}
<section><h2>Notas emitidas</h2>${docs}</section>
<p class="muted">Página feita pelo RGNotas a pedido de ${escape(page.companyName)}. Não compartilhe este link.</p>
</main></body></html>`;
}
