import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync, type ValidationError } from 'class-validator';
import { toQuoteFields } from './quotes.controller';
import {
  LinkQuoteInvoiceDto,
  ListQuotesQueryDto,
  SaveQuoteDto,
  SetQuoteStatusDto,
  cleanQuoteTaxId,
} from './quotes.dto';

const fieldsOf = (list: ValidationError[], parent = ''): string[] =>
  list.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    return error.children?.length ? fieldsOf(error.children, field) : [field];
  });

const errors = (cls: new () => object, body: object) =>
  fieldsOf(validateSync(plainToInstance(cls, body)));

const quote = (over: Record<string, unknown> = {}) => ({
  companyId: '0b7c3a52-6d8f-4d9c-9a51-2f0d7a6c1e11',
  customer: {
    name: ' Maria Souza ',
    taxId: '529.982.247-25',
    email: 'Maria@Example.com',
    city: 'Recife',
    state: 'pe',
  },
  service: { description: 'Consultoria', code: '010101' },
  amountCents: 150000,
  validUntil: '2027-01-15',
  ...over,
});

describe('quotes DTOs', () => {
  it('accepts a full quote and one with only the required fields', () => {
    expect(errors(SaveQuoteDto, quote())).toEqual([]);
    expect(
      errors(SaveQuoteDto, {
        companyId: quote().companyId,
        customer: { name: 'Maria' },
        service: { description: 'Aula', code: '080201' },
        amountCents: 1,
      }),
    ).toEqual([]);
  });

  it('refuses a missing customer name, a bad service code, zero and too-big amounts and bad dates', () => {
    expect(
      errors(
        SaveQuoteDto,
        quote({
          customer: { name: '' },
          service: { description: 'x', code: '123' },
          amountCents: 0,
          validUntil: '15/01/2027',
        }),
      ).sort(),
    ).toEqual(['amountCents', 'customer.name', 'service.code', 'validUntil']);
    expect(errors(SaveQuoteDto, quote({ amountCents: 1_000_000_001 }))).toEqual(
      ['amountCents'],
    );
    expect(
      errors(
        SaveQuoteDto,
        quote({
          customer: { name: 'a', email: 'nope', state: 'Pernambuco' },
        }),
      ).sort(),
    ).toEqual(['customer.email', 'customer.state']);
  });

  it('takes only the known statuses and a whole page', () => {
    expect(errors(ListQuotesQueryDto, { status: 'invoiced' })).toEqual([]);
    expect(errors(ListQuotesQueryDto, { status: 'paid' })).toEqual(['status']);
    expect(errors(ListQuotesQueryDto, { limit: '101' })).toEqual(['limit']);
    expect(errors(SetQuoteStatusDto, { status: 'accepted' })).toEqual([]);
    expect(errors(SetQuoteStatusDto, { status: 'invoiced' })).toEqual([
      'status',
    ]);
    expect(errors(LinkQuoteInvoiceDto, { invoiceId: 'x' })).toEqual([
      'invoiceId',
    ]);
  });

  it('keeps a valid CPF or CNPJ without punctuation and refuses an invalid one', () => {
    expect(cleanQuoteTaxId('529.982.247-25')).toBe('52998224725');
    expect(cleanQuoteTaxId('11.222.333/0001-81')).toBe('11222333000181');
    expect(cleanQuoteTaxId('  ')).toBeNull();
    expect(cleanQuoteTaxId(undefined)).toBeNull();
    expect(cleanQuoteTaxId('123.456.789-00')).toBeUndefined();
  });

  it('saves the body trimmed, with the e-mail in lower case and the UF in capitals', () => {
    expect(
      toQuoteFields(plainToInstance(SaveQuoteDto, quote({ notes: '  ' }))),
    ).toEqual({
      companyId: quote().companyId,
      customer: {
        name: 'Maria Souza',
        taxId: '52998224725',
        email: 'maria@example.com',
        city: 'Recife',
        state: 'PE',
      },
      service: {
        description: 'Consultoria',
        code: '010101',
        municipalityCode: null,
      },
      amountCents: 150000,
      notes: null,
      validUntil: '2027-01-15',
    });
  });

  it('refuses an invalid CPF with the field that failed', () => {
    const dto = plainToInstance(
      SaveQuoteDto,
      quote({ customer: { name: 'Maria', taxId: '111.111.111-11' } }),
    );
    expect(() => toQuoteFields(dto)).toThrow(BadRequestException);
    try {
      toQuoteFields(dto);
    } catch (error) {
      expect((error as BadRequestException).getResponse()).toMatchObject({
        code: 'validation_error',
        details: [{ field: 'customer.taxId', code: 'invalid' }],
      });
    }
  });
});
