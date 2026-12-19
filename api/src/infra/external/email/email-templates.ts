/**
 * RGNotas's transactional emails, written as plain TypeScript.
 * One function per email; the layout and blocks below keep them all alike.
 */

/** E-mail de contato exibido nos e-mails; self-hosted pode trocar via SUPPORT_EMAIL. */
export const supportEmail = (): string =>
  process.env.SUPPORT_EMAIL?.trim() || 'contato@rgconnect.tech';

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
  /** Full From header; when absent the provider's EMAIL_FROM is used. */
  from?: string;
  /** Sender name on EMAIL_FROM's address (e.g. the company that charges); ignored when `from` is set. */
  fromName?: string;
  replyTo?: string;
  /** Extra headers, e.g. List-Unsubscribe. */
  headers?: Record<string, string>;
  /** Files sent with the message (base64, so the queued job stays plain JSON). */
  attachments?: EmailAttachment[];
};

export type EmailAttachment = {
  filename: string;
  contentBase64: string;
  contentType: string;
};

/** RGConnect brand blue on light backgrounds. */
const BLUE = '#1f6feb';
/** Type-only RGNotas wordmark (RGConnect family): "RG" in the text color, "Notas" in blue. */
export const WORDMARK_HTML = `RG<span style="color:${BLUE}">Notas</span>`;
const FONT = "-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** A piece of an email: the html to show and the same thing as plain text. */
type Block = { html: string; text: string };

export const paragraph = (value: string): Block => ({
  html: `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#3f3f46">${escapeHtml(value)}</p>`,
  text: value,
});

export const heading = (value: string): Block => ({
  html: `<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#18181b">${escapeHtml(value)}</h1>`,
  text: value,
});

export const note = (value: string): Block => ({
  html: `<p style="margin:16px 0 0;font-size:14px;line-height:1.6;color:#71717a">${escapeHtml(value)}</p>`,
  text: value,
});

export const code = (value: string): Block => ({
  html: `<p style="margin:0 0 16px;padding:16px;text-align:center;font-size:36px;font-weight:700;letter-spacing:0.3em;color:${BLUE};background:#eaf1fe;border:1px solid #c8dafc;border-radius:12px;font-family:ui-monospace,Menlo,Consolas,monospace">${escapeHtml(value)}</p>`,
  text: value,
});

export const button = (url: string, label: string): Block => ({
  html: `<p style="margin:0 0 16px"><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:600;color:#ffffff;background:${BLUE};border-radius:10px;text-decoration:none">${escapeHtml(label)}</a></p>`,
  text: `${label}: ${url}`,
});

/** Label/value lines, e.g. the details of an invoice. */
export const details = (rows: Array<[string, string]>): Block => ({
  html: `<table role="presentation" style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#3f3f46">${rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:2px 16px 2px 0;color:#71717a;vertical-align:top">${escapeHtml(label)}</td><td style="padding:2px 0;word-break:break-all">${escapeHtml(value)}</td></tr>`,
    )
    .join('')}</table>`,
  text: rows.map(([label, value]) => `${label}: ${value}`).join('\n'),
});

/** The frame: grey background, logo and name on top, a white card with the content. */
export function emailLayout(
  subject: string,
  blocks: Block[],
  options: { logo?: boolean } = {},
): RenderedEmail {
  const { logo = true } = options;
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#fafafa;font-family:${FONT}">
<table role="presentation" width="100%" style="background:#fafafa"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:480px">
${
  logo
    ? `<tr><td style="padding:0 0 16px;font-size:20px;font-weight:700;letter-spacing:0.01em;color:#18181b">${WORDMARK_HTML}</td></tr>`
    : ''
}
<tr><td style="padding:28px;background:#ffffff;border:1px solid #e4e4e7;border-radius:16px">${blocks.map((b) => b.html).join('')}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text: blocks.map((b) => b.text).join('\n\n') };
}

export function otpEmail(input: {
  code: string;
  expiresInMinutes: number;
}): RenderedEmail {
  return emailLayout('Seu código de acesso ao RGNotas', [
    paragraph('Digite este código para entrar no RGNotas:'),
    code(input.code),
    note(
      `O código expira em ${input.expiresInMinutes} minutos. Se não foi você, ignore este e-mail.`,
    ),
  ]);
}

export function welcomeEmail(input: {
  name?: string;
  dashboardUrl: string;
}): RenderedEmail {
  return emailLayout('Sua conta no RGNotas está pronta', [
    paragraph(
      input.name?.trim()
        ? `Olá, ${input.name.trim()}. Sua conta no RGNotas está pronta.`
        : 'Olá. Sua conta no RGNotas está pronta.',
    ),
    button(input.dashboardUrl, 'Abrir o RGNotas'),
  ]);
}

export function creditsLowEmail(input: {
  planName: string;
  remaining: number;
  total: number;
  billingUrl: string;
  /** Days until the credits run out at the recent pace; left out when there is not enough history. */
  daysLeft?: number | null;
}): RenderedEmail {
  const blocks = [
    paragraph(
      `Restam ${input.remaining} de ${input.total} notas no plano ${input.planName}.`,
    ),
  ];
  if (input.daysLeft != null && input.daysLeft > 0)
    blocks.push(
      paragraph(
        `No ritmo atual, seus créditos acabam em ~${input.daysLeft} ${input.daysLeft === 1 ? 'dia' : 'dias'}.`,
      ),
    );
  blocks.push(button(input.billingUrl, 'Comprar créditos'));
  return emailLayout('Seus créditos estão acabando', blocks);
}

export function scheduleRetryEmail(input: {
  count: number;
  schedules: string;
  reason: string;
  billingUrl: string;
  schedulesUrl: string;
}): RenderedEmail {
  return emailLayout('Notas agendadas não foram emitidas', [
    paragraph(
      `${input.count} ${input.count === 1 ? 'nota agendada não foi emitida' : 'notas agendadas não foram emitidas'}: ${input.reason}`,
    ),
    paragraph(input.schedules),
    button(input.billingUrl, 'Ver plano e créditos'),
  ]);
}

export function schedulePausedEmail(input: {
  companyName: string;
  amount: string;
  reason: string;
  schedulesUrl: string;
}): RenderedEmail {
  return emailLayout('Uma nota recorrente foi pausada', [
    paragraph(
      `A nota recorrente de ${input.amount} da empresa ${input.companyName} foi pausada: ${input.reason}`,
    ),
    button(input.schedulesUrl, 'Ver notas agendadas'),
  ]);
}

const LOWERCASE_WORDS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

/** "PEDRO HENRIQUE DA SILVA" becomes "Pedro Henrique da Silva". Names already in mixed case stay as they are. */
export function toTitleCase(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (clean !== clean.toLocaleUpperCase('pt-BR')) return clean;
  return clean
    .toLocaleLowerCase('pt-BR')
    .split(' ')
    .map((word, i) =>
      i > 0 && LOWERCASE_WORDS.has(word)
        ? word
        : word.charAt(0).toLocaleUpperCase('pt-BR') + word.slice(1),
    )
    .join(' ');
}

/** One line of plain text: no line breaks or control characters, so nothing can end up in another header. */
function singleLine(value: string): string {
  return Array.from(value)
    .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? ' ' : c))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

const DISPLAY_NAME_MAX = 64;

/** A company name that is safe to show as the sender name: one line, no quotes, brackets or backslashes, at most 64 characters. */
export function senderDisplayName(name: string | null | undefined): string {
  const clean = singleLine(name ?? '')
    .replace(/["<>\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, DISPLAY_NAME_MAX)
    .trim();
  return clean || 'RGNotas';
}

const NEEDS_QUOTING = /[()<>[\]:;@,."]/;

/** `Padaria Exemplo <noreply@rgconnect.tech>`; the name is quoted (RFC 5322) only when it has special characters. */
export function formatFromHeader(
  displayName: string | null | undefined,
  address: string,
): string {
  const name = senderDisplayName(displayName);
  const shown = NEEDS_QUOTING.test(name) ? `"${name}"` : name;
  return `${shown} <${address}>`;
}

const SERVICE_MAX = 140;

function truncate(value: string, max: number): string {
  const clean = singleLine(value);
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export type InvoiceEmailRow = { label: string; value: string };

/** The permanent addresses the invoice e-mails carry instead of attachments. */
export type DownloadLinksInput = { pdf: string; xml: string };

/** "Baixar PDF" and "Baixar XML" buttons; each one downloads the file straight away. */
function downloadButtonsHtml(
  links: DownloadLinksInput,
  color: string = BLUE,
): string {
  const style = (primary: boolean) =>
    `display:inline-block;padding:12px 22px;margin:0 8px 8px 0;font-size:15px;font-weight:600;border-radius:10px;text-decoration:none;${primary ? `color:#ffffff;background:${color}` : `color:${color};background:#ffffff;border:1px solid ${color}`}`;
  return `<p style="margin:20px 0 0"><a href="${escapeHtml(links.pdf)}" style="${style(true)}">Baixar PDF</a><a href="${escapeHtml(links.xml)}" style="${style(false)}">Baixar XML</a></p>`;
}

function downloadLinksText(links: DownloadLinksInput): string {
  return [`Baixar PDF: ${links.pdf}`, `Baixar XML: ${links.xml}`].join('\n');
}

/** The same buttons as blocks, for the layout used by the NF-e and NFC-e e-mails. */
const downloadBlock = (links: DownloadLinksInput): Block => ({
  html: downloadButtonsHtml(links),
  text: downloadLinksText(links),
});

/** The e-mail that delivers an invoice to the taker. It looks like it comes from the issuing company, not from RGNotas. */
function invoiceEmailLayout(input: {
  subject: string;
  greeting: string;
  headline: string;
  rows: InvoiceEmailRow[];
  service: { description: string; amount: string };
  links: DownloadLinksInput;
  footer: string;
}): RenderedEmail {
  const rowsHtml = input.rows
    .map(
      (r) =>
        `<tr><td style="padding:4px 16px 4px 0;font-size:14px;color:#6b7280;vertical-align:top;white-space:nowrap">${escapeHtml(r.label)}</td><td style="padding:4px 0;font-size:14px;color:#111827;text-align:right;vertical-align:top;word-break:break-word">${escapeHtml(r.value)}</td></tr>`,
    )
    .join('');
  const divider =
    '<div style="margin:16px 0;border-top:1px solid #ececec"></div>';
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(input.subject)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:${FONT}">
<table role="presentation" width="100%" style="background:#f5f5f5"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:520px">
<tr><td style="padding:28px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px">
<p style="margin:0 0 4px;font-size:16px;line-height:1.5;color:#111827">${escapeHtml(input.greeting)}</p>
<p style="margin:0;font-size:18px;font-weight:700;line-height:1.4;color:#111827">${escapeHtml(input.headline)}</p>
${divider}
<table role="presentation" width="100%" style="border-collapse:collapse">${rowsHtml}</table>
${divider}
<table role="presentation" width="100%" style="border-collapse:collapse"><tr><td style="padding:0 16px 0 0;font-size:14px;font-weight:700;color:#111827;vertical-align:top;word-break:break-word">${escapeHtml(input.service.description)}</td><td style="padding:0;font-size:14px;font-weight:700;color:#111827;text-align:right;vertical-align:top;white-space:nowrap">${escapeHtml(input.service.amount)}</td></tr></table>
${downloadButtonsHtml(input.links, '#111827')}
</td></tr>
<tr><td style="padding:16px 8px 0;font-size:12px;line-height:1.5;color:#9ca3af;text-align:center">${escapeHtml(input.footer)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    `${input.greeting}\n${input.headline}`,
    input.rows.map((r) => `${r.label}: ${r.value}`).join('\n'),
    `${input.service.description}: ${input.service.amount}`,
    downloadLinksText(input.links),
    input.footer,
  ].join('\n\n');
  return { subject: input.subject, html, text };
}

function invoiceFooter(company: string): string {
  return `Este e-mail foi enviado pelo sistema de emissão de nota fiscal RGNotas. Em caso de dúvidas, fale direto com ${company}.`;
}

function invoiceGreeting(customerName: string | null | undefined): string {
  const name = toTitleCase(customerName ?? '');
  return name ? `Olá, ${name},` : 'Olá,';
}

export function nfseDocumentsReadyEmail(input: {
  companyName: string;
  customerName: string;
  amount: string;
  number: string;
  issueDate: string;
  description: string;
  /** Authorization protocol, shown only when we have one. */
  protocol?: string | null;
  links: DownloadLinksInput;
  isTest: boolean;
}): RenderedEmail {
  const company = senderDisplayName(input.companyName);
  const rows: InvoiceEmailRow[] = [
    { label: 'Emitente', value: company },
    { label: 'Número', value: input.number },
    { label: 'Data de emissão', value: input.issueDate },
  ];
  const protocol = input.protocol?.trim();
  if (protocol)
    rows.push({ label: 'Protocolo de autorização', value: protocol });
  const subject = `${company} - Sua nota fiscal nº ${singleLine(input.number)}`;
  return invoiceEmailLayout({
    subject: input.isTest ? `[TESTE] ${subject}` : subject,
    greeting: invoiceGreeting(input.customerName),
    headline: 'Você recebeu uma nota fiscal',
    rows,
    service: {
      description: truncate(input.description, SERVICE_MAX),
      amount: input.amount,
    },
    links: input.links,
    footer: invoiceFooter(company),
  });
}

/** The NF-e (model 55) sent to the customer: same layout as the NFS-e one, with the key and series. */
export function nfeAuthorizedEmail(input: {
  companyName: string;
  customerName: string;
  amount: string;
  number: string;
  series: string;
  issueDate: string;
  accessKey: string;
  links: DownloadLinksInput;
  isTest: boolean;
}): RenderedEmail {
  const subject = `Sua nota fiscal eletrônica nº ${singleLine(input.number)} - ${singleLine(input.companyName)}`;
  const email = emailLayout(
    subject,
    [
      heading('Sua nota fiscal eletrônica está disponível'),
      paragraph(
        `Olá, ${input.customerName}! A empresa ${input.companyName} emitiu uma NF-e para você.`,
      ),
      details([
        ['Valor da nota', input.amount],
        ['Número', input.number],
        ['Série', input.series],
        ['Data de emissão', input.issueDate],
        ['Chave de acesso', input.accessKey],
      ]),
      paragraph(
        'Baixe o DANFE em PDF e o XML da nota pelos botões abaixo. Guarde o XML: ele é o documento fiscal. Este e-mail é apenas informativo, você não precisa fazer nada.',
      ),
      downloadBlock(input.links),
      ...(input.isTest
        ? [
            note(
              'Nota emitida em ambiente de teste (homologação): não tem valor fiscal.',
            ),
          ]
        : []),
      note(
        `Enviado automaticamente em nome de ${input.companyName}. Não responda este e-mail; em caso de dúvidas, entre em contato diretamente com o emissor da nota.`,
      ),
    ],
    { logo: false },
  );
  return input.isTest ? { ...email, subject: `[TESTE] ${subject}` } : email;
}

/** The e-mail of an authorized NFC-e to the consumer who gave an address: links to the cupom (DANFCE) and the XML. */
export function nfceAuthorizedEmail(input: {
  companyName: string;
  customerName: string;
  amount: string;
  number: string;
  series: string;
  issueDate: string;
  accessKey: string;
  links: DownloadLinksInput;
  isTest: boolean;
}): RenderedEmail {
  const subject = `Sua NFC-e nº ${singleLine(input.number)} - ${singleLine(input.companyName)}`;
  const email = emailLayout(
    subject,
    [
      heading('Sua NFC-e está disponível'),
      paragraph(
        `${input.customerName ? `Olá, ${input.customerName}!` : 'Olá!'} A empresa ${input.companyName} emitiu uma NFC-e (nota fiscal de consumidor) para você.`,
      ),
      details([
        ['Valor da nota', input.amount],
        ['Número', input.number],
        ['Série', input.series],
        ['Data de emissão', input.issueDate],
        ['Chave de acesso', input.accessKey],
      ]),
      paragraph(
        'Baixe o cupom (DANFCE) em PDF e o XML da nota pelos botões abaixo. Guarde o XML: ele é o documento fiscal. Este e-mail é apenas informativo, você não precisa fazer nada.',
      ),
      downloadBlock(input.links),
      ...(input.isTest
        ? [
            note(
              'Nota emitida em ambiente de teste (homologação): não tem valor fiscal.',
            ),
          ]
        : []),
      note(
        `Enviado automaticamente em nome de ${input.companyName}. Não responda este e-mail; em caso de dúvidas, entre em contato diretamente com o emissor da nota.`,
      ),
    ],
    { logo: false },
  );
  return input.isTest ? { ...email, subject: `[TESTE] ${subject}` } : email;
}

export function creditsAddedEmail(input: {
  units: number;
  billingUrl: string;
}): RenderedEmail {
  return emailLayout('Créditos adicionados', [
    paragraph(
      `${input.units} ${input.units === 1 ? 'nota foi adicionada' : 'notas foram adicionadas'} à sua conta.`,
    ),
    button(input.billingUrl, 'Ver créditos'),
  ]);
}

export function invoiceRejectedEmail(input: {
  reason: string;
  invoiceUrl: string;
}): RenderedEmail {
  return emailLayout('Uma nota foi rejeitada', [
    paragraph(
      `Uma nota fiscal foi rejeitada e precisa de revisão. Motivo: ${input.reason}`,
    ),
    button(input.invoiceUrl, 'Revisar nota'),
    note(
      'Se outras notas forem rejeitadas na próxima hora, não enviaremos novos avisos: veja todas no painel.',
    ),
  ]);
}

/** Rejected note, with the reason in plain words and a way back to fix it. */
export function invoiceRejectedHelpEmail(input: {
  reason: string;
  invoiceUrl: string;
}): RenderedEmail {
  return emailLayout('Uma nota foi rejeitada', [
    paragraph('Uma nota fiscal foi rejeitada pelo governo e não foi emitida.'),
    paragraph(`O que aconteceu: ${input.reason}`),
    button(input.invoiceUrl, 'Corrigir e emitir de novo'),
    note(
      'Se outras notas forem rejeitadas na próxima hora, não enviaremos novos avisos: veja todas no painel.',
    ),
  ]);
}

/** Sent once per workspace, when the first live invoice is authorized. */
export function firstInvoiceEmail(input: {
  customerEmailed: boolean;
  integrationsUrl: string;
}): RenderedEmail {
  return emailLayout('Sua primeira nota fiscal saiu', [
    paragraph(
      'Parabéns: sua primeira nota fiscal pelo RGNotas foi autorizada.',
    ),
    paragraph(
      input.customerEmailed
        ? 'Ela já foi enviada por e-mail ao seu cliente.'
        : 'Você pode baixar o PDF e o XML na página da nota.',
    ),
    paragraph(
      'Para dar menos trabalho nas próximas, conecte a sua cobrança, agende as notas que se repetem ou cadastre o seu contador.',
    ),
    button(input.integrationsUrl, 'Conectar minha cobrança'),
  ]);
}

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** First day of the month: what was issued in the month that ended. */
export function monthlySummaryEmail(input: {
  monthLabel: string;
  count: number;
  total: string;
  topCustomers: string[];
  rejected: number;
  creditsRemaining: number;
  hasAccountant: boolean;
  accountantUrl: string;
}): RenderedEmail {
  const blocks = [
    paragraph(
      `Em ${input.monthLabel} você emitiu ${plural(input.count, 'nota', 'notas')}, somando ${input.total}.`,
    ),
  ];
  if (input.topCustomers.length > 0)
    blocks.push(
      paragraph(
        `${input.topCustomers.length === 1 ? 'Cliente' : 'Clientes'} de maior valor: ${input.topCustomers.join(', ')}.`,
      ),
    );
  if (input.rejected > 0)
    blocks.push(
      paragraph(
        `${plural(input.rejected, 'nota foi rejeitada', 'notas foram rejeitadas')} pelo governo e não ${input.rejected === 1 ? 'foi emitida' : 'foram emitidas'}.`,
      ),
    );
  blocks.push(
    paragraph(
      `Ainda restam ${plural(input.creditsRemaining, 'nota', 'notas')} na sua conta.`,
    ),
    button(
      input.accountantUrl,
      input.hasAccountant ? 'Enviar ao contador' : 'Cadastrar contador',
    ),
  );
  return emailLayout(
    `Resumo de ${input.monthLabel}: ${plural(input.count, 'nota emitida', 'notas emitidas')}`,
    blocks,
  );
}

/** One reminder, a day after a checkout was started and not paid. */
export function paymentPendingEmail(input: {
  what: string;
  billingUrl: string;
}): RenderedEmail {
  return emailLayout('Seu pagamento ficou pendente', [
    paragraph(
      `Você começou a comprar ${input.what}, mas o pagamento não foi concluído. Nada foi cobrado.`,
    ),
    button(input.billingUrl, 'Tentar de novo'),
    note(
      'Se desistiu, é só ignorar este e-mail. Não enviaremos outro lembrete desta compra.',
    ),
  ]);
}

/** A sale from a payment platform that could not become an invoice. Reason and next step in plain words. */
export function integrationSaleNeedsAttentionEmail(input: {
  platform: string;
  amount: string;
  date: string;
  buyerName: string | null;
  reasonTitle: string;
  reasonAction: string;
  saleUrl: string;
  pendingCount: number;
}): RenderedEmail {
  const rows: Array<[string, string]> = [
    ['Plataforma', input.platform],
    ['Valor', input.amount],
    ['Data', input.date],
  ];
  if (input.buyerName) rows.push(['Cliente', input.buyerName]);
  return emailLayout('Uma venda está esperando você para virar nota', [
    paragraph(
      `Recebemos uma venda de ${input.platform}, mas ainda não conseguimos emitir a nota fiscal dela.`,
    ),
    details(rows),
    paragraph(`O que aconteceu: ${input.reasonTitle}`),
    paragraph(`O que fazer: ${input.reasonAction}`),
    button(input.saleUrl, 'Resolver esta venda'),
    ...(input.pendingCount > 1
      ? [
          note(
            `Você tem ${input.pendingCount} vendas esperando. Veja todas no painel.`,
          ),
        ]
      : []),
  ]);
}

/** One e-mail a day when many sales wait, instead of one per sale. */
export function integrationSalesDigestEmail(input: {
  count: number;
  listUrl: string;
}): RenderedEmail {
  return emailLayout('Vendas esperando você para virar nota', [
    paragraph(
      `Você tem ${input.count} ${input.count === 1 ? 'venda' : 'vendas'} das integrações que ainda não viraram nota fiscal.`,
    ),
    paragraph('Abra cada uma, complete os dados e emita a nota.'),
    button(input.listUrl, 'Ver vendas pendentes'),
    note(
      'Para não lotar sua caixa de entrada, enviamos no máximo 1 resumo por dia.',
    ),
  ]);
}

export function apiKeyCreatedEmail(input: {
  name: string;
  keysUrl: string;
}): RenderedEmail {
  return emailLayout('Nova chave de API criada', [
    paragraph(
      `Uma chave de API de produção chamada "${input.name}" foi criada na sua conta.`,
    ),
    button(input.keysUrl, 'Ver chaves de API'),
    note('Se não foi você ou alguém da sua equipe, revogue a chave agora.'),
  ]);
}

export type TwoFactorChange =
  'enabled' | 'disabled' | 'reset' | 'recovery_used' | 'codes_regenerated';

/** Security notice: a change in the user's two-step verification. */
export function twoFactorChangedEmail(input: {
  change: TwoFactorChange;
  settingsUrl: string;
  /** Recovery codes still unused, for `recovery_used`. */
  codesLeft?: number;
}): RenderedEmail {
  const text: Record<TwoFactorChange, [string, string]> = {
    enabled: [
      'Verificação em duas etapas ativada',
      'A verificação em duas etapas foi ativada na sua conta. A partir de agora, depois do código por e-mail ou do login com Google ou GitHub, também pedimos o código do seu aplicativo autenticador.',
    ],
    disabled: [
      'Verificação em duas etapas desativada',
      'A verificação em duas etapas foi desativada na sua conta. O login volta a pedir só o código por e-mail ou o Google/GitHub.',
    ],
    reset: [
      'Verificação em duas etapas removida pelo suporte',
      'A pedido, o suporte removeu a verificação em duas etapas da sua conta. Ative de novo em Configurações assim que entrar.',
    ],
    recovery_used: [
      'Código de recuperação usado',
      `Um código de recuperação foi usado para entrar na sua conta. Restam ${input.codesLeft ?? 0}. Se acabarem, gere novos em Configurações.`,
    ],
    codes_regenerated: [
      'Novos códigos de recuperação',
      'Novos códigos de recuperação foram gerados para a sua conta. Os antigos não funcionam mais.',
    ],
  };
  const [title, body] = text[input.change];
  return emailLayout(title, [
    paragraph(body),
    button(input.settingsUrl, 'Abrir configurações'),
    note(
      'Se não foi você, entre agora, ative a verificação em duas etapas e fale com o suporte.',
    ),
  ]);
}

/** Security notice: a passkey was added to or removed from the user's account. */
export function passkeyChangedEmail(input: {
  change: 'added' | 'removed';
  name: string;
  settingsUrl: string;
}): RenderedEmail {
  const added = input.change === 'added';
  return emailLayout(added ? 'Nova passkey na sua conta' : 'Passkey removida', [
    paragraph(
      added
        ? `A passkey "${input.name}" foi adicionada à sua conta. Com ela, dá para entrar sem código por e-mail, usando a digital, o rosto ou o PIN do aparelho.`
        : `A passkey "${input.name}" foi removida da sua conta e não serve mais para entrar.`,
    ),
    button(input.settingsUrl, 'Abrir configurações'),
    note(
      'Se não foi você, entre agora, remova as passkeys que não reconhece e encerre as outras sessões em Configurações.',
    ),
  ]);
}

export function mcpConnectedEmail(input: {
  clientName: string;
  connectionsUrl: string;
}): RenderedEmail {
  return emailLayout('Novo aplicativo conectado', [
    paragraph(`${input.clientName} foi conectado à sua conta em produção.`),
    button(input.connectionsUrl, 'Ver conexões'),
    note('Se não reconhece essa conexão, desconecte-a agora.'),
  ]);
}

export function creditsExhaustedEmail(input: {
  billingUrl: string;
}): RenderedEmail {
  return emailLayout('Seus créditos acabaram', [
    paragraph(
      'Você usou todas as notas e não conseguimos emitir uma nota. Adicione notas ou mude de plano para voltar a emitir.',
    ),
    button(input.billingUrl, 'Adicionar créditos'),
  ]);
}

export function paymentFailedEmail(input: {
  billingUrl: string;
}): RenderedEmail {
  return emailLayout('Não conseguimos cobrar sua assinatura', [
    paragraph(
      'O pagamento da sua assinatura falhou. Atualize a forma de pagamento para não perder o plano.',
    ),
    button(input.billingUrl, 'Atualizar pagamento'),
  ]);
}

export function subscriptionCanceledEmail(input: {
  billingUrl: string;
}): RenderedEmail {
  return emailLayout('Sua assinatura foi cancelada', [
    paragraph(
      'Sua assinatura do RGNotas foi cancelada. Veja seu plano e seus créditos na página de cobrança.',
    ),
    button(input.billingUrl, 'Ver planos'),
  ]);
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'administrador',
  developer: 'desenvolvedor',
  billing: 'cobrança',
};

export function memberInvitedEmail(input: {
  name?: string;
  role: string;
  inviterName?: string;
  acceptUrl: string;
}): RenderedEmail {
  const who = input.inviterName
    ? `${input.inviterName} convidou você`
    : 'Você foi convidado';
  return emailLayout('Convite para uma conta no RGNotas', [
    ...(input.name?.trim() ? [paragraph(`Olá, ${input.name.trim()}.`)] : []),
    paragraph(
      `${who} para uma conta no RGNotas como ${ROLE_LABELS[input.role] ?? input.role}.`,
    ),
    button(input.acceptUrl, 'Aceitar convite'),
    note(
      'Entre com este mesmo e-mail. O link vale por 7 dias e só pode ser usado uma vez. Se não esperava o convite, ignore este e-mail.',
    ),
  ]);
}

export function memberJoinedEmail(input: {
  name: string;
  email: string;
  role: string;
  membersUrl: string;
}): RenderedEmail {
  return emailLayout('Convite aceito', [
    paragraph(
      `${input.name || input.email} (${input.email}) aceitou o convite e já tem acesso à conta como ${ROLE_LABELS[input.role] ?? input.role}.`,
    ),
    button(input.membersUrl, 'Ver membros'),
    note('Se não reconhece essa pessoa, remova o acesso na página de membros.'),
  ]);
}

export function certificateExpiringEmail(input: {
  companyName: string;
  stage: 30 | 15 | 7 | 0;
  validUntil: string;
  certificateUrl: string;
}): RenderedEmail {
  if (input.stage === 0)
    return emailLayout('Certificado digital vencido', [
      paragraph(
        `O certificado digital da empresa ${input.companyName} venceu em ${input.validUntil}. Enquanto não for trocado, não é possível emitir notas.`,
      ),
      button(input.certificateUrl, 'Enviar novo certificado'),
    ]);
  return emailLayout(`Certificado digital vence em ${input.stage} dias`, [
    paragraph(
      `O certificado digital da empresa ${input.companyName} vence em ${input.validUntil}. Depois dessa data não será possível emitir notas.`,
    ),
    button(input.certificateUrl, 'Enviar novo certificado'),
  ]);
}

/** `NFS-e 123`, or just "A nota" when the number is not known. */
function invoiceLabel(nfseNumber: number | null): string {
  return nfseNumber ? `A NFS-e ${nfseNumber}` : 'Uma nota';
}

export function invoiceCancelledOnPortalEmail(input: {
  nfseNumber: number | null;
  reason: string | null;
  invoiceUrl: string;
}): RenderedEmail {
  return emailLayout('Uma nota foi cancelada no portal', [
    paragraph(
      `${invoiceLabel(input.nfseNumber)} foi cancelada direto no portal nacional da NFS-e, não pelo RGNotas. Ela já aparece como cancelada no painel.`,
    ),
    ...(input.reason ? [paragraph(`Motivo informado: ${input.reason}`)] : []),
    button(input.invoiceUrl, 'Ver nota'),
  ]);
}

export function invoiceRejectedByTakerEmail(input: {
  nfseNumber: number | null;
  reason: string | null;
  invoiceUrl: string;
}): RenderedEmail {
  return emailLayout('O cliente rejeitou uma nota', [
    paragraph(
      `${invoiceLabel(input.nfseNumber)} foi rejeitada pelo tomador no portal nacional. Ela continua autorizada, mas vale conversar com o cliente.`,
    ),
    ...(input.reason ? [paragraph(`Motivo informado: ${input.reason}`)] : []),
    button(input.invoiceUrl, 'Ver nota'),
  ]);
}

export function invoiceBlockedOnPortalEmail(input: {
  nfseNumber: number | null;
  invoiceUrl: string;
}): RenderedEmail {
  return emailLayout('Uma nota foi bloqueada pelo município', [
    paragraph(
      `${invoiceLabel(input.nfseNumber)} foi bloqueada pelo município por ofício. Ela continua autorizada, mas procure a prefeitura para entender o motivo.`,
    ),
    button(input.invoiceUrl, 'Ver nota'),
  ]);
}

/** An off-line NFC-e is 20 hours old and the SEFAZ still has not received it. */
export function nfceContingencyDeadlineEmail(input: {
  number: number | null;
  deadline: string;
  documentUrl: string;
}): RenderedEmail {
  const label = input.number ? `A NFC-e ${input.number}` : 'Uma NFC-e';
  return emailLayout('Uma NFC-e em contingência ainda não foi enviada', [
    paragraph(
      `${label} foi emitida em contingência off-line, já está com o consumidor e ainda não chegou à SEFAZ. O prazo para enviar é ${input.deadline}.`,
    ),
    paragraph(
      'Continuamos tentando sozinhos. Se a SEFAZ continuar fora do ar perto do prazo, fale com o seu contador.',
    ),
    button(input.documentUrl, 'Ver nota'),
  ]);
}

/** Daily summary of the events of one company's notes. Only the lines that have something to say. */
export function fiscalEventsDigestEmail(input: {
  companyName: string;
  cancelledPurchases: ReadonlyArray<{
    number: string | null;
    supplier: string | null;
  }>;
  correctedPurchases: number;
  deadlineSoon: number;
  rejectedIssued: number;
  searchStopped: boolean;
  eventsUrl: string;
}): RenderedEmail {
  const lines: Block[] = [];
  const cancelled = input.cancelledPurchases;
  if (cancelled.length > 0) {
    const names = cancelled
      .slice(0, 5)
      .map((note) =>
        [note.number ? `nota ${note.number}` : 'uma nota', note.supplier]
          .filter(Boolean)
          .join(' de '),
      )
      .join('; ');
    const more = cancelled.length > 5 ? ` e mais ${cancelled.length - 5}` : '';
    lines.push(
      paragraph(
        `${plural(cancelled.length, 'Uma nota de compra foi cancelada', `${cancelled.length} notas de compra foram canceladas`)} pelo fornecedor: ${names}${more}. Confira se a mercadoria entrou no estoque.`,
      ),
    );
  }
  if (input.correctedPurchases > 0)
    lines.push(
      paragraph(
        `${plural(input.correctedPurchases, 'Uma nota de compra recebeu', `${input.correctedPurchases} notas de compra receberam`)} carta de correção.`,
      ),
    );
  if (input.deadlineSoon > 0)
    lines.push(
      paragraph(
        `${plural(input.deadlineSoon, 'Uma nota de compra precisa', `${input.deadlineSoon} notas de compra precisam`)} de resposta (confirmação ou desconhecimento) nos próximos 15 dias. O prazo é de 90 dias desde a emissão.`,
      ),
    );
  if (input.rejectedIssued > 0)
    lines.push(
      paragraph(
        `${plural(input.rejectedIssued, 'Um evento', `${input.rejectedIssued} eventos`)} das notas emitidas pela empresa (cancelamento ou carta de correção) ${plural(input.rejectedIssued, 'foi recusado', 'foram recusados')} pela SEFAZ.`,
      ),
    );
  if (input.searchStopped)
    lines.push(
      paragraph(
        'A busca automática das notas de compra parou por uma recusa ou espera da SEFAZ. Veja o motivo na tela de notas de compra.',
      ),
    );
  return emailLayout(`Eventos das notas de ${input.companyName}`, [
    ...lines,
    button(input.eventsUrl, 'Abrir o painel de eventos'),
    note(
      'Você recebe este resumo uma vez por dia, só quando há novidade. Para parar, desligue o resumo diário no painel de eventos.',
    ),
  ]);
}

/** A webhook gave up after every retry. No url, secret or body: only which event, and where to look. */
export function webhookDeliveryFailedEmail(input: {
  eventType: string;
  webhooksUrl: string;
}): RenderedEmail {
  return emailLayout('Um aviso não chegou ao seu sistema', [
    paragraph(
      `Tentamos enviar o aviso "${input.eventType}" ao seu sistema várias vezes e não conseguimos. Envie de novo quando ele voltar a funcionar.`,
    ),
    button(input.webhooksUrl, 'Ver avisos enviados'),
    note('Você recebe no máximo um e-mail por hora para cada webhook.'),
  ]);
}

export function planGrantEndingEmail(input: {
  planName: string;
  until: string;
  stage: 7 | 1;
  billingUrl: string;
}): RenderedEmail {
  const when = input.stage === 1 ? 'amanhã' : 'em 7 dias';
  return emailLayout(`Seu plano ${input.planName} termina ${when}`, [
    paragraph(
      `O plano ${input.planName} da sua conta foi liberado sem cobrança até ${input.until}. Depois dessa data, para continuar emitindo pelo plano, escolha uma assinatura.`,
    ),
    button(input.billingUrl, 'Ver planos'),
  ]);
}

export function pixExpiredEmail(input: { billingUrl: string }): RenderedEmail {
  return emailLayout('Seu Pix expirou', [
    paragraph(
      'O Pix expirou sem ser pago e nada foi cobrado. Se ainda quiser comprar, gere um novo.',
    ),
    button(input.billingUrl, 'Gerar novo Pix'),
  ]);
}

export function paymentMismatchEmail(input: {
  billingUrl: string;
}): RenderedEmail {
  return emailLayout('Recebemos um valor diferente no seu Pix', [
    paragraph(
      'O valor pago no Pix é diferente do valor da cobrança, por isso não liberamos os créditos nem o plano.',
    ),
    paragraph(
      `Escreva para ${supportEmail()} para resolvermos, ou gere um novo Pix com o valor correto.`,
    ),
    button(input.billingUrl, 'Ver cobrança'),
  ]);
}

/** The month package for the accountant: a download link, never an attachment. */
export function accountantPackageEmail(input: {
  companyName: string;
  companyTaxId: string;
  /** "novembro de 2026" */
  monthLabel: string;
  count: number;
  /** "R$ 12.345,67" */
  total: string;
  downloadUrl: string;
  /** "18/11/2026" */
  expiresOn: string;
  /** The revenue spreadsheet attached to the e-mail, when there is one. */
  workbookName?: string | null;
}): RenderedEmail {
  const cnpj =
    input.companyTaxId.length === 14
      ? input.companyTaxId.replace(
          /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
          '$1.$2.$3/$4-$5',
        )
      : input.companyTaxId;
  return emailLayout(
    `Notas fiscais de ${input.companyName}, ${input.monthLabel}`,
    [
      paragraph(
        `${input.companyName} (CNPJ ${cnpj}) enviou o pacote das notas fiscais de serviço (NFS-e) de ${input.monthLabel}.`,
      ),
      details([
        ['Notas', String(input.count)],
        ['Valor total', input.total],
      ]),
      paragraph(
        'O pacote traz o XML e o PDF de cada nota e uma planilha de resumo (resumo.csv). O valor total não inclui as notas canceladas.',
      ),
      ...(input.workbookName
        ? [
            paragraph(
              `Em anexo vai a planilha do faturamento do mês (${input.workbookName}): o total por tipo de nota, os impostos destacados nas notas (ISS, ISS retido, retenções federais e valor aproximado dos tributos), o faturamento por cliente e por serviço ou produto.`,
            ),
          ]
        : []),
      button(input.downloadUrl, 'Baixar o pacote'),
      note(
        `O link vale até ${input.expiresOn} e abre sem login. Não o encaminhe a quem não deva ver essas notas.`,
      ),
    ],
  );
}

function formatTaxId(taxId: string): string {
  return taxId.length === 14
    ? taxId.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
    : taxId;
}

/** Sent once to an accountant's address when a company sets it, so a wrong address is noticed. */
export function accountantWelcomeEmail(input: {
  companyName: string;
  companyTaxId: string;
}): RenderedEmail {
  return emailLayout('Você vai receber as notas fiscais de uma empresa', [
    paragraph(
      `A empresa ${input.companyName} (CNPJ ${formatTaxId(input.companyTaxId)}) vai enviar as notas fiscais do mês para este e-mail todo dia 1º pela RGNotas.`,
    ),
    note('Se não for você, ignore este e-mail e avise a empresa.'),
  ]);
}

export function accountantPackageEmptyEmail(input: {
  companyName: string;
  monthLabel: string;
  companyUrl: string;
}): RenderedEmail {
  return emailLayout('Não enviamos o pacote ao contador', [
    paragraph(
      `Não enviamos ao seu contador o pacote de ${input.monthLabel} da empresa ${input.companyName} porque não houve notas no mês.`,
    ),
    paragraph(
      'Se você emitiu notas por outro meio, avise o contador por conta própria.',
    ),
    button(input.companyUrl, 'Abrir a empresa'),
  ]);
}

export function accountantPackageTooLargeEmail(input: {
  companyName: string;
  monthLabel: string;
  count: number;
  limit: number;
  companyUrl: string;
}): RenderedEmail {
  return emailLayout('O pacote do contador ficou grande demais', [
    paragraph(
      `Não enviamos ao seu contador o pacote de ${input.monthLabel} da empresa ${input.companyName}: o mês teve ${input.count} notas e o pacote comporta até ${input.limit}.`,
    ),
    paragraph(
      `Escreva para ${supportEmail()} que enviamos o pacote em partes.`,
    ),
    button(input.companyUrl, 'Abrir a empresa'),
  ]);
}

export function accountantPackageFailedEmail(input: {
  companyName: string;
  monthLabel: string;
  companyUrl: string;
}): RenderedEmail {
  return emailLayout('Não conseguimos enviar o pacote ao contador', [
    paragraph(
      `Não conseguimos enviar ao seu contador o pacote de ${input.monthLabel} da empresa ${input.companyName}.`,
    ),
    paragraph(
      'Você pode baixar o pacote no painel ou tentar o envio de novo pela página da empresa.',
    ),
    button(input.companyUrl, 'Abrir a empresa'),
  ]);
}

export interface ManualReviewNote {
  /** "NFS-e 123", "NF-e 45"... */
  label: string;
  url: string;
  reason: string | null;
}

/**
 * Notes the government did not confirm yet, still waiting for a person after days. `final` is the
 * second warning: the automatic look at the note is about to stop.
 */
export function manualReviewWarningEmail(input: {
  notes: ManualReviewNote[];
  more: number;
  final: boolean;
}): RenderedEmail {
  const count = input.notes.length + input.more;
  const one = count === 1;
  return emailLayout(
    one
      ? 'Uma nota está em revisão manual'
      : `${count} notas estão em revisão manual`,
    [
      paragraph(
        one
          ? 'O governo ainda não confirmou se esta nota foi emitida. Por segurança, o RGNotas não emite de novo sozinho para não duplicar a nota.'
          : 'O governo ainda não confirmou se estas notas foram emitidas. Por segurança, o RGNotas não emite de novo sozinho para não duplicar as notas.',
      ),
      ...(input.final
        ? [
            paragraph(
              'Elas já passam de 25 dias e logo o RGNotas para de perguntar ao governo por conta própria. Resolva agora.',
            ),
          ]
        : []),
      details(
        input.notes.map((n): [string, string] => [
          n.label,
          n.reason ? `${n.reason} ${n.url}` : n.url,
        ]),
      ),
      ...(input.more > 0
        ? [note(`E mais ${input.more}: veja todas no painel.`)]
        : []),
      paragraph(
        'O que você pode fazer: abra a nota e escolha "Tentar de novo" (o RGNotas pergunta ao governo e, se a nota existir, ela é autorizada, sem duplicar) ou "Descartar" (só encerra a nota e devolve o crédito se o governo confirmar que ela não existe).',
      ),
      button(
        input.notes[0].url,
        one ? 'Abrir a nota' : 'Abrir a primeira nota',
      ),
    ],
  );
}

/** The same warning for the platform team: which workspace, how many notes and how old. */
export function manualReviewOpsEmail(input: {
  tenantId: string;
  count: number;
  final: boolean;
  rows: Array<[string, string]>;
}): RenderedEmail {
  return emailLayout(
    `[RGNotas] Notas em revisão manual há dias (${input.count})`,
    [
      paragraph(
        `O workspace ${input.tenantId} tem ${input.count} nota(s) em revisão manual ${input.final ? 'perto do limite de consulta automática' : 'há alguns dias'}. Os administradores do workspace foram avisados.`,
      ),
      details(input.rows),
    ],
    { logo: false },
  );
}

/** Amounts of the yearly MEI limit, already formatted ("R$ 1.250,00"). */
export interface MeiLimitEmailInput {
  /** 80: the revenue reached 80% of the limit. 100: it passed the limit. */
  level: 80 | 100;
  companyName: string;
  year: number;
  billed: string;
  limit: string;
  /** What is left up to the limit, or how far over it the year is (`over`). */
  difference: string;
  over: boolean;
  tolerance: string;
  percent: string;
  url: string;
}

/**
 * The warning that the yearly revenue of a MEI reached 80% of the limit, or passed it. It says what
 * the tolerance means; it never asks for anything: the MEI keeps issuing.
 */
export function meiLimitEmail(input: MeiLimitEmailInput): RenderedEmail {
  const passed = input.level === 100;
  return emailLayout(
    passed
      ? `${input.companyName} passou do teto do MEI`
      : `${input.companyName} chegou a ${input.percent} do teto do MEI`,
    [
      paragraph(
        passed
          ? `O faturamento de ${input.year} de ${input.companyName} passou do teto anual do MEI.`
          : `O faturamento de ${input.year} de ${input.companyName} já chegou perto do teto anual do MEI.`,
      ),
      details([
        [`Já faturado em ${input.year}`, input.billed],
        ['Teto do MEI', input.limit],
        [
          input.over ? 'Passou do teto em' : 'Ainda cabe até o teto',
          input.difference,
        ],
        ['Tolerância (20% acima)', `até ${input.tolerance}`],
      ]),
      paragraph(
        'O que a tolerância significa: se o ano fechar até 20% acima do teto, o MEI paga imposto sobre o que passou e vira ME (microempresa) no ano seguinte. Se passar de 20%, a exclusão do MEI vale desde janeiro, com imposto de todo o ano.',
      ),
      note(
        'O RGNotas continua emitindo as notas: este é só um aviso. O total soma as notas emitidas pelo RGNotas, as NFS-e emitidas fora dele que o portal nacional mostra e o valor que você informou como faturado fora do RGNotas. NF-e e NFC-e emitidas em outros sistemas só entram se você informar o valor.',
      ),
      button(input.url, 'Ver o teto do MEI'),
    ],
  );
}

/** Renewal invoice around the due date; the PDF goes attached. */
export function renewalInvoiceEmail(input: {
  stage: 'before' | 'due' | 'overdue' | 'final';
  /** Days left, for `before`. */
  daysLeft: number;
  automatic: boolean;
  planName: string;
  amount: string;
  dueDate: string;
  number: string;
  instructions: string[];
  pixCode: string | null;
  payUrl: string;
}): RenderedEmail {
  const when = input.daysLeft === 1 ? 'amanhã' : `em ${input.daysLeft} dias`;
  const subject = input.automatic
    ? `Sua assinatura ${input.planName} renova ${when}`
    : input.stage === 'before'
      ? `Sua fatura do plano ${input.planName} vence ${when}`
      : input.stage === 'due'
        ? `Sua fatura do plano ${input.planName} vence hoje`
        : input.stage === 'overdue'
          ? `Sua fatura do plano ${input.planName} está vencida`
          : `Último dia para pagar o plano ${input.planName}`;
  const blocks = [
    heading(subject),
    details([
      ['Fatura', input.number],
      ['Plano', input.planName],
      ['Valor', input.amount],
      ['Vencimento', input.dueDate],
    ]),
    ...input.instructions.map((line) => paragraph(line)),
  ];
  if (input.pixCode && !input.automatic) {
    blocks.push(paragraph('Pix copia e cola:'));
    blocks.push({
      html: `<p style="margin:0 0 16px;padding:12px;font-size:12px;line-height:1.5;word-break:break-all;color:#18181b;background:#f4f4f5;border-radius:8px;font-family:ui-monospace,Menlo,Consolas,monospace">${escapeHtml(input.pixCode)}</p>`,
      text: input.pixCode,
    });
  }
  blocks.push(
    button(input.payUrl, input.automatic ? 'Ver cobrança' : 'Pagar agora'),
  );
  blocks.push(
    note(
      'A fatura em PDF está anexada. Se já pagou, desconsidere esta mensagem.',
    ),
  );
  return emailLayout(subject, blocks);
}

/** An unpaid plan after the grace: paused, a last warning, then the account suspended. */
export function nonpaymentEmail(input: {
  stage: 'paused' | 'warning' | 'suspended';
  planName: string;
  amount: string;
  dueDate: string;
  /** The day the account is (or was) suspended. */
  suspendDate: string;
  payUrl: string;
}): RenderedEmail {
  const subject =
    input.stage === 'paused'
      ? `Seu plano ${input.planName} está pausado por falta de pagamento`
      : input.stage === 'warning'
        ? `Sua conta será suspensa em ${input.suspendDate}`
        : 'Sua conta foi suspensa por falta de pagamento';
  const body =
    input.stage === 'paused'
      ? `O prazo para pagar a fatura terminou e a emissão de notas está pausada. Pague até ${input.suspendDate} para evitar a suspensão da conta.`
      : input.stage === 'warning'
        ? `A fatura do plano continua em aberto. Se não for paga até ${input.suspendDate}, a conta será suspensa: painel, API e integrações param até o pagamento.`
        : 'A fatura do plano não foi paga e a conta foi suspensa: painel, API e integrações estão parados. Nada foi apagado. Assim que o pagamento for confirmado, a conta volta a funcionar sozinha.';
  return emailLayout(subject, [
    heading(subject),
    details([
      ['Plano', input.planName],
      ['Valor', input.amount],
      ['Vencimento', input.dueDate],
    ]),
    paragraph(body),
    button(input.payUrl, 'Pagar agora'),
    note('Se já pagou, desconsidere esta mensagem.'),
  ]);
}

/** After a Pix payment of the plan (card payments get the receipt from the card processor). */
export function paymentReceiptEmail(input: {
  planName: string;
  amount: string;
  paidAt: string;
  paidUntil: string;
  number: string;
  billingUrl: string;
}): RenderedEmail {
  const subject = `Recebemos o pagamento do plano ${input.planName}`;
  return emailLayout(subject, [
    heading(subject),
    details([
      ['Recibo', input.number],
      ['Plano', input.planName],
      ['Valor pago', input.amount],
      ['Pago em', input.paidAt],
      ['Plano ativo até', input.paidUntil],
    ]),
    paragraph('Obrigado! O recibo em PDF está anexado.'),
    button(input.billingUrl, 'Ver cobrança'),
  ]);
}

/** To the platform admins: a customer paid a plan or extra invoices. */
export function saleNoticeEmail(input: {
  /** "Plano Solo (anual)" or "10 notas avulsas". */
  item: string;
  amount: string;
  /** Pix (Efí), Pix (Woovi), Pix (chave) or Cartão. */
  method: string;
  paidAt: string;
  customerName: string | null;
  customerEmail: string | null;
  /** The coupon discount ("R$ 0,11"), when one was used. */
  discount: string | null;
  adminUrl: string;
}): RenderedEmail {
  const subject = `Nova venda: ${input.item} (${input.amount})`;
  const rows: Array<[string, string]> = [
    ['O que foi pago', input.item],
    ['Valor', input.amount],
    ['Forma de pagamento', input.method],
    ['Pago em', input.paidAt],
  ];
  if (input.discount) rows.push(['Desconto de cupom', input.discount]);
  if (input.customerName) rows.push(['Cliente', input.customerName]);
  if (input.customerEmail)
    rows.push(['E-mail do cliente', input.customerEmail]);
  return emailLayout(subject, [
    heading(subject),
    details(rows),
    button(input.adminUrl, 'Abrir o Admin'),
  ]);
}

const SIGN_IN_METHOD: Record<string, string> = {
  'magic-link': 'Código por e-mail',
  'oauth-google': 'Google',
  'oauth-github': 'GitHub',
};

/** Security notice: a sign-in from a browser the person has not used recently. */
export function newSignInEmail(input: {
  device: string;
  method: string | null;
  /** The IP cut to its network ("187.12.34.x"), never the full address. */
  ipPrefix: string | null;
  at: Date;
  sessionsUrl: string;
}): RenderedEmail {
  const zone = { timeZone: 'America/Sao_Paulo' } as const;
  const when = `${new Intl.DateTimeFormat('pt-BR', { ...zone, dateStyle: 'short' }).format(input.at)} às ${new Intl.DateTimeFormat('pt-BR', { ...zone, timeStyle: 'short' }).format(input.at)}`;
  const rows: Array<[string, string]> = [
    ['Quando', `${when} (horário de Brasília)`],
    ['Dispositivo', input.device],
  ];
  if (input.method)
    rows.push(['Como entrou', SIGN_IN_METHOD[input.method] ?? input.method]);
  if (input.ipPrefix) rows.push(['Rede (IP aproximado)', input.ipPrefix]);
  return emailLayout('Novo acesso à sua conta', [
    paragraph(
      'Sua conta foi acessada de um navegador que você não usou nos últimos meses.',
    ),
    details(rows),
    paragraph('Se foi você, não precisa fazer nada.'),
    button(input.sessionsUrl, 'Ver sessões e dispositivos'),
    note(
      'Se não foi você, encerre essa sessão em Configurações → Sessões e dispositivos e ative a verificação em duas etapas.',
    ),
  ]);
}

/**
 * A Pix charge for a note, sent to the customer on behalf of the company: no product branding, the
 * sender name is the company's.
 */
export function noteChargeEmail(input: {
  companyName: string;
  customerName: string | null;
  /** "NF-e 77", "NFS-e 12"... */
  documentLabel: string;
  amount: string;
  dueDate: string;
  /** Null for a boleto whose Pix Efí did not return. */
  pixCode: string | null;
  payUrl: string | null;
  /** Boleto com Pix: the linha digitável and the boleto's page. */
  billet?: { barcode: string; link: string | null };
  isTest: boolean;
}): RenderedEmail {
  const company = singleLine(input.companyName);
  const subject = `${input.isTest ? '[TESTE] ' : ''}Cobrança da ${input.documentLabel} - ${company}`;
  const code = (value: string): Block => ({
    html: `<p style="margin:0 0 16px;padding:12px;font-size:12px;line-height:1.5;word-break:break-all;color:#18181b;background:#f4f4f5;border-radius:8px;font-family:ui-monospace,Menlo,Consolas,monospace">${escapeHtml(value)}</p>`,
    text: value,
  });
  const blocks: Block[] = [
    paragraph(invoiceGreeting(input.customerName)),
    heading(
      input.billet
        ? `${company} enviou um boleto`
        : `${company} enviou uma cobrança por Pix`,
    ),
    details([
      ['Referente a', input.documentLabel],
      ['Valor', input.amount],
      ['Vencimento', input.dueDate],
    ]),
  ];
  if (input.billet) {
    blocks.push(
      paragraph('Linha digitável do boleto:'),
      code(input.billet.barcode),
    );
    if (input.billet.link)
      blocks.push(button(input.billet.link, 'Ver o boleto'));
  }
  if (input.pixCode) {
    blocks.push(
      paragraph(
        input.billet ? 'Ou pague com Pix copia e cola:' : 'Pix copia e cola:',
      ),
      code(input.pixCode),
    );
    if (input.payUrl && !input.billet)
      blocks.push(button(input.payUrl, 'Pagar com Pix'));
  }
  if (input.isTest)
    blocks.push(
      note(
        input.billet
          ? 'Cobrança de teste: o boleto e o código Pix não movimentam dinheiro de verdade.'
          : 'Cobrança de teste: o código Pix não movimenta dinheiro de verdade.',
      ),
    );
  blocks.push(
    note(
      `Se já pagou, desconsidere esta mensagem. Em caso de dúvidas, fale direto com ${company}.`,
    ),
  );
  return {
    ...emailLayout(subject, blocks, { logo: false }),
    fromName: company,
  };
}

/** Reminder of a note's charge to the customer, on behalf of the company (no product branding). */
export function receivableReminderEmail(input: {
  stage: 'before' | 'due' | 'overdue';
  companyName: string;
  customerName: string | null;
  documentLabel: string;
  amount: string;
  dueDate: string;
  /** The Pix copia e cola, while the charge can still be paid. */
  pixCode: string | null;
  payUrl: string | null;
  isTest: boolean;
}): RenderedEmail {
  const company = singleLine(input.companyName);
  const what = `a cobrança da ${input.documentLabel}`;
  const headline =
    input.stage === 'before'
      ? `Lembrete: ${what} vence amanhã`
      : input.stage === 'due'
        ? `Lembrete: ${what} vence hoje`
        : `${what.charAt(0).toUpperCase()}${what.slice(1)} está vencida`;
  const subject = `${input.isTest ? '[TESTE] ' : ''}${headline} - ${company}`;
  const blocks: Block[] = [
    paragraph(invoiceGreeting(input.customerName)),
    heading(headline),
    details([
      ['Referente a', input.documentLabel],
      ['Valor', input.amount],
      ['Vencimento', input.dueDate],
    ]),
  ];
  if (input.pixCode) {
    blocks.push(paragraph('Pix copia e cola:'));
    blocks.push({
      html: `<p style="margin:0 0 16px;padding:12px;font-size:12px;line-height:1.5;word-break:break-all;color:#18181b;background:#f4f4f5;border-radius:8px;font-family:ui-monospace,Menlo,Consolas,monospace">${escapeHtml(input.pixCode)}</p>`,
      text: input.pixCode,
    });
    if (input.payUrl) blocks.push(button(input.payUrl, 'Pagar com Pix'));
  } else if (input.stage === 'overdue') {
    blocks.push(paragraph(`Para combinar o pagamento, fale com ${company}.`));
  }
  if (input.isTest)
    blocks.push(
      note(
        'Cobrança de teste: o código Pix não movimenta dinheiro de verdade.',
      ),
    );
  blocks.push(
    note(
      `Se já pagou, desconsidere esta mensagem. Em caso de dúvidas, fale direto com ${company}.`,
    ),
  );
  return {
    ...emailLayout(subject, blocks, { logo: false }),
    fromName: company,
  };
}
