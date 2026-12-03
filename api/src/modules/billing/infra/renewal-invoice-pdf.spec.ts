import { inflateSync } from 'node:zlib';
import { renderRenewalInvoicePdf } from './renewal-invoice-pdf';
import type { RenewalInvoice } from '../domain/renewal-invoice';

const invoice: RenewalInvoice = {
  number: 'FAT-20261220-AB12CD',
  issuerName: 'Contabilidade Exemplo',
  customerName: 'Ana Souza',
  customerEmail: 'ana@exemplo.com',
  planName: 'Solo',
  cycle: 'monthly',
  periodStart: new Date('2026-12-20T03:00:00Z'),
  periodEnd: new Date('2027-01-20T03:00:00Z'),
  amountCents: 4_987,
  dueDate: new Date('2026-12-20T03:00:00Z'),
  method: 'pix_key',
  pixCode:
    '00020126360014br.gov.bcb.pix0114+5562999999999520400005303986540549.875802BR5909Ana Souza6007Goiania62160512ABCDEFGHJKLM6304ABCD',
  payUrl: 'https://exemplo.com/app/billing',
  graceDays: 7,
  paidAt: null,
};

/** The text drawn on the pages (pdfkit compresses each content stream). */
function pageText(pdf: Buffer): string {
  const raw = pdf.toString('latin1');
  const out: string[] = [];
  let at = 0;
  for (;;) {
    const start = raw.indexOf('stream\n', at);
    if (start < 0) break;
    const end = raw.indexOf('\nendstream', start);
    try {
      out.push(
        inflateSync(Buffer.from(raw.slice(start + 7, end), 'latin1')).toString(
          'latin1',
        ),
      );
    } catch {
      // Not a deflated stream (an image).
    }
    at = end + 10;
  }
  return out.join('\n');
}

describe('renderRenewalInvoicePdf', () => {
  it('renders an A4 PDF with the issuer chosen in the admin and no fixed brand', async () => {
    const pdf = await renderRenewalInvoicePdf(invoice);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const raw = pdf.toString('latin1');
    expect(raw).toContain('Contabilidade Exemplo');
    expect(raw.toLowerCase()).not.toContain('rgnotas');
    expect(pageText(pdf).toLowerCase()).not.toContain('rgnotas');
  });

  it('renders a receipt without the QR', async () => {
    const pdf = await renderRenewalInvoicePdf({
      ...invoice,
      paidAt: new Date('2026-12-18T15:00:00Z'),
    });
    expect(pdf.toString('latin1')).toContain('Recibo FAT-20261220-AB12CD');
    expect(pdf.toString('latin1')).not.toContain('/Subtype /Image');
  });
});
