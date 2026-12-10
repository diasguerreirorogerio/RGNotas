import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ConnectPixAccountDto, CreatePixChargeDto } from './receivables.dto';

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
});
