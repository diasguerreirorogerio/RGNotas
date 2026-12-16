import { FakeAccountAudit } from '@/modules/account-audit/testing/fake-account-audit';
import { NfeAuditTrail, nfeAuditLabel } from './nfe-audit-trail';

const call = { tenantId: 't-1', environment: 'test' as const };

describe('NfeAuditTrail', () => {
  it('names the document by model, number and series', () => {
    expect(nfeAuditLabel({ model: 55, number: 12, series: 1 })).toBe(
      'NF-e nº 12 série 1',
    );
    expect(nfeAuditLabel({ model: 65, number: null })).toBe('NFC-e');
  });

  it('records issue, cancel, correction, e-mail and voided numbers', async () => {
    const audit = new FakeAccountAudit();
    const trail = new NfeAuditTrail(audit);
    await trail.issued(call, { id: 'd-1', model: 65 }, '  Maria  ');
    await trail.cancelled(call, { id: 'd-1', model: 65, number: 7, series: 2 });
    await trail.corrected(call, { id: 'd-2', model: 55 }, 3);
    await trail.emailResent(call, { id: 'd-2', model: 55 });
    await trail.numbersVoided(call, {
      companyId: 'c-1',
      model: 55,
      series: 1,
      start: 10,
      end: 12,
    });
    expect(
      audit.events.map((e) => [
        e.action,
        e.target?.type,
        e.target?.id,
        e.target?.label ?? null,
        e.metadata,
      ]),
    ).toEqual([
      ['invoice.issued', 'invoice', 'd-1', 'Maria', { type: 'nfce' }],
      [
        'invoice.cancelled',
        'invoice',
        'd-1',
        'NFC-e nº 7 série 2',
        { type: 'nfce' },
      ],
      [
        'invoice.corrected',
        'invoice',
        'd-2',
        'NF-e',
        { type: 'nfe', sequence: 3 },
      ],
      ['invoice.email_resent', 'invoice', 'd-2', 'NF-e', { type: 'nfe' }],
      [
        'invoice.numbers_voided',
        'company',
        'c-1',
        null,
        { model: 55, series: 1, start: 10, end: 12 },
      ],
    ]);
    expect(audit.events.every((e) => e.environment === 'test')).toBe(true);
  });

  it('never breaks the action when the recorder fails or is missing', async () => {
    const failing = new NfeAuditTrail({
      record: () => Promise.reject(new Error('down')),
    });
    await expect(
      failing.issued(call, { id: 'd-1', model: 55 }),
    ).resolves.toBeUndefined();
    await expect(
      new NfeAuditTrail().cancelled(call, { id: 'd-1', model: 55 }),
    ).resolves.toBeUndefined();
  });
});
