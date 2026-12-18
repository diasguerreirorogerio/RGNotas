import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CashMovementDto, OpenCashSessionDto } from './cash-sessions.dto';

const errors = (cls: new () => object, body: object) =>
  validateSync(plainToInstance(cls, body)).map((e) => e.property);

describe('cash session DTOs', () => {
  it.each(['0', '100', '100.5', '100.50', '9999999.99'])('takes %s', (v) => {
    expect(errors(OpenCashSessionDto, { openingFloat: v })).toEqual([]);
  });

  it.each(['-1', '1,50', '10000000', '01', '1.555', ''])('refuses %s', (v) => {
    expect(errors(OpenCashSessionDto, { openingFloat: v })).toEqual([
      'openingFloat',
    ]);
  });

  it('takes only withdrawal and supply', () => {
    expect(errors(CashMovementDto, { kind: 'supply', amount: '5' })).toEqual(
      [],
    );
    expect(errors(CashMovementDto, { kind: 'sale', amount: '5' })).toEqual([
      'kind',
    ]);
  });
});
