import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import {
  formatBrl,
  formatBrtDate,
  paymentInstructions,
  type RenewalInvoice,
} from '../domain/renewal-invoice';

const INK = '#18181b';
const MUTED = '#71717a';
const HAIR = '#e4e4e7';
const LEFT = 50;
const WIDTH = 495;

const METHOD_LABEL: Record<RenewalInvoice['method'], string> = {
  card: 'Cartão (cobrança automática)',
  pix_auto: 'Pix Automático',
  pix_key: 'Pix',
  manual: 'Pix ou cartão',
};

/**
 * The invoice (or receipt) as an A4 PDF. Only the built-in Helvetica (WinAnsi covers Portuguese),
 * no logo and no fixed brand: the issuer is the display name set in Admin → Cobrança.
 */
export async function renderRenewalInvoicePdf(
  invoice: RenewalInvoice,
): Promise<Buffer> {
  const receipt = invoice.paidAt !== null;
  const qr = invoice.pixCode
    ? await QRCode.toBuffer(invoice.pixCode, {
        margin: 0,
        width: 360,
        errorCorrectionLevel: 'M',
      })
    : null;
  const doc = new PDFDocument({
    size: 'A4',
    margin: 50,
    info: {
      Title: `${receipt ? 'Recibo' : 'Fatura'} ${invoice.number}`,
      Author: invoice.issuerName,
    },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(18);
  doc.text(invoice.issuerName, LEFT, 50, { width: WIDTH * 0.6 });
  doc.font('Helvetica-Bold').fontSize(14);
  doc.text(receipt ? 'RECIBO' : 'FATURA', LEFT, 52, {
    width: WIDTH,
    align: 'right',
  });
  doc.font('Helvetica').fontSize(9).fillColor(MUTED);
  doc.text(invoice.number, LEFT, 72, { width: WIDTH, align: 'right' });

  let y = 110;
  doc
    .moveTo(LEFT, y)
    .lineTo(LEFT + WIDTH, y)
    .strokeColor(HAIR)
    .stroke();
  y += 16;

  const rows: Array<[string, string]> = [
    ['Cliente', invoice.customerName],
    ['E-mail', invoice.customerEmail],
    [
      'Plano',
      `${invoice.planName} (${invoice.cycle === 'annual' ? 'anual' : 'mensal'})`,
    ],
    [
      'Período',
      `${formatBrtDate(invoice.periodStart)} a ${formatBrtDate(invoice.periodEnd)}`,
    ],
    ['Forma de pagamento', METHOD_LABEL[invoice.method]],
    receipt
      ? ['Pago em', formatBrtDate(invoice.paidAt!)]
      : ['Vencimento', formatBrtDate(invoice.dueDate)],
  ];
  for (const [label, value] of rows) {
    doc.font('Helvetica').fontSize(10).fillColor(MUTED);
    doc.text(label, LEFT, y, { width: 150 });
    doc.fillColor(INK).text(value, LEFT + 150, y, { width: WIDTH - 150 });
    y = Math.max(y + 18, doc.y + 4);
  }

  y += 8;
  doc.rect(LEFT, y, WIDTH, 44).fillColor('#f4f4f5').fill();
  doc.fillColor(MUTED).font('Helvetica').fontSize(10);
  doc.text(receipt ? 'Valor pago' : 'Valor a pagar', LEFT + 14, y + 16);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(16);
  doc.text(formatBrl(invoice.amountCents), LEFT, y + 13, {
    width: WIDTH - 14,
    align: 'right',
  });
  y += 64;

  if (qr && !receipt) {
    doc.image(qr, LEFT, y, { width: 130 });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(10);
    doc.text('Pix copia e cola', LEFT + 150, y);
    doc.font('Courier').fontSize(8).fillColor(INK);
    doc.text(invoice.pixCode!, LEFT + 150, y + 16, {
      width: WIDTH - 150,
      lineBreak: true,
    });
    y = Math.max(y + 150, doc.y + 12);
  }

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11);
  doc.text(receipt ? 'Situação' : 'Como pagar', LEFT, y);
  y = doc.y + 6;
  doc.font('Helvetica').fontSize(10).fillColor(INK);
  for (const line of paymentInstructions(invoice)) {
    doc.text(`• ${line}`, LEFT, y, { width: WIDTH });
    y = doc.y + 4;
  }
  if (!receipt) {
    doc.fillColor(MUTED).fontSize(9);
    doc.text(`Página de cobrança: ${invoice.payUrl}`, LEFT, y + 8, {
      width: WIDTH,
      link: invoice.payUrl,
    });
  }

  doc.fillColor(MUTED).font('Helvetica').fontSize(8);
  doc.text(
    receipt
      ? 'Este recibo comprova o pagamento da assinatura e não é documento fiscal.'
      : 'Esta fatura não é documento fiscal.',
    LEFT,
    770,
    { width: WIDTH, align: 'center' },
  );
  doc.end();
  return done;
}
