import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  ConnectPixAccountDto,
  CreatePixChargeDto,
  CreateReceivableDto,
  ListReceivablesQueryDto,
  MarkReceivablePaidDto,
  SetReceivableRemindDto,
} from './receivables.dto';

const errors = (cls: new () => object, body: object) =>
  validateSync(plainToInstance(cls, body)).map((e) => e.property);

describe('receivables DTOs', () => {
  it('accepts an empty charge (the defaults) and a full one', () => {
    expect(errors(CreatePixChargeDto, {})).toEqual([]);
    expect(
      errors(CreatePixChargeDto, {
        dueDays: 30,
        amountCents: 1,
        sendEmail: true,
        email: 'a@b.com',
      }),
    ).toEqual([]);
  });

  it('refuses due days out of 1-30, amounts below 1 cent and bad e-mails', () => {
    expect(errors(CreatePixChargeDto, { dueDays: 0 })).toEqual(['dueDays']);
    expect(errors(CreatePixChargeDto, { dueDays: 31 })).toEqual(['dueDays']);
    expect(errors(CreatePixChargeDto, { amountCents: 0 })).toEqual([
      'amountCents',
    ]);
    expect(errors(CreatePixChargeDto, { amountCents: 1.5 })).toEqual([
      'amountCents',
    ]);
    expect(errors(CreatePixChargeDto, { email: 'x' })).toEqual(['email']);
  });

  it('needs the App ID', () => {
    expect(errors(ConnectPixAccountDto, {})).toEqual(['appId']);
    expect(errors(ConnectPixAccountDto, { appId: 'x'.repeat(30) })).toEqual([]);
  });

  it('validates the Contas a receber inputs', () => {
    expect(errors(CreatePixChargeDto, { remind: 'yes' })).toEqual(['remind']);
    expect(errors(CreateReceivableDto, { dueDays: 30, remind: true })).toEqual(
      [],
    );
    expect(errors(CreateReceivableDto, { dueDays: 31 })).toEqual(['dueDays']);
    expect(
      errors(ListReceivablesQueryDto, {
        filter: 'overdue',
        limit: '200',
        offset: '0',
        search: 'Maria',
      }),
    ).toEqual([]);
    expect(errors(ListReceivablesQueryDto, { filter: 'late' })).toEqual([
      'filter',
    ]);
    expect(errors(ListReceivablesQueryDto, { limit: '201' })).toEqual([
      'limit',
    ]);
    expect(errors(ListReceivablesQueryDto, { companyId: 'x' })).toEqual([
      'companyId',
    ]);
    expect(errors(MarkReceivablePaidDto, {})).toEqual([]);
    expect(errors(MarkReceivablePaidDto, { paidAt: '2026-12-09' })).toEqual([]);
    expect(errors(MarkReceivablePaidDto, { paidAt: 'ontem' })).toEqual([
      'paidAt',
    ]);
    expect(errors(SetReceivableRemindDto, {})).toEqual(['remind']);
  });
});
