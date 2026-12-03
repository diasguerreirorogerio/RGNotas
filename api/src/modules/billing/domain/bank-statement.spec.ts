import {
  matchStatement,
  parseAmountCents,
  parseBankStatement,
  parseStatementDate,
  StatementFormatError,
} from './bank-statement';

const OFX = `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261203000000[-3:BRT]
<TRNAMT>49.87
<FITID>abc-1
<MEMO>Transferência recebida pelo Pix - ANA SOUZA
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261203000000[-3:BRT]
<TRNAMT>-10.00
<FITID>abc-2
<MEMO>Pagamento
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

describe('bank statement', () => {
  it('reads OFX credits only', () => {
    expect(parseBankStatement(OFX)).toEqual([
      {
        ref: 'abc-1',
        date: '2026-12-03',
        amountCents: 4987,
        description: 'Transferência recebida pelo Pix - ANA SOUZA',
      },
    ]);
  });

  it('reads the Nubank CSV (comma, dot decimals)', () => {
    const csv =
      'Data,Valor,Identificador,Descrição\n03/12/2026,49.87,id-1,"Transferência recebida pelo Pix - ANA, ME"\n03/12/2026,-5.00,id-2,Compra\n';
    expect(parseBankStatement(csv)).toEqual([
      {
        ref: 'id-1',
        date: '2026-12-03',
        amountCents: 4987,
        description: 'Transferência recebida pelo Pix - ANA, ME',
      },
    ]);
  });

  it('reads a semicolon CSV with Brazilian numbers and hashes lines without an id', () => {
    const [credit] = parseBankStatement(
      'Data;Histórico;Valor\n2026-12-03;PIX RECEBIDO;1.234,56\n',
    );
    expect(credit.amountCents).toBe(123456);
    expect(credit.ref).toMatch(/^h[0-9a-f]{24}$/);
  });

  it('refuses a CSV without date or amount columns', () => {
    expect(() => parseBankStatement('a,b\n1,2')).toThrow(StatementFormatError);
  });

  it('parses amounts and dates', () => {
    expect(parseAmountCents('R$ 49,87')).toBe(4987);
    expect(parseAmountCents('(3.50)')).toBe(-350);
    expect(parseAmountCents('abc')).toBeNull();
    expect(parseStatementDate('20261203')).toBe('2026-12-03');
    expect(parseStatementDate('x')).toBeNull();
  });

  describe('matching', () => {
    const at = new Date('2026-12-02T15:00:00Z');
    const credit = (
      ref: string,
      amountCents: number,
      description = '',
      date = '2026-12-03',
    ) => ({
      ref,
      date,
      amountCents,
      description,
    });

    it('pairs by amount inside the window and skips used entries', () => {
      const pending = [
        { id: 'p1', txid: 'TX1', amountCents: 4987, createdAt: at },
      ];
      expect(matchStatement([credit('c1', 4987)], pending, new Set())).toEqual([
        {
          paymentId: 'p1',
          status: 'matched',
          credit: credit('c1', 4987),
          byTxid: false,
        },
      ]);
      expect(
        matchStatement([credit('c1', 4987)], pending, new Set(['c1'])),
      ).toEqual([]);
      expect(
        matchStatement(
          [credit('c1', 4987, '', '2027-02-01')],
          pending,
          new Set(),
        ),
      ).toEqual([]);
    });

    it('leaves two credits of the same amount to the admin, unless the txid tells them apart', () => {
      const pending = [
        { id: 'p1', txid: 'TX1', amountCents: 4987, createdAt: at },
      ];
      const both = [credit('c1', 4987), credit('c2', 4987, 'pix TX1')];
      expect(
        matchStatement(
          [credit('c1', 4987), credit('c3', 4987)],
          pending,
          new Set(),
        )[0].status,
      ).toBe('ambiguous');
      expect(matchStatement(both, pending, new Set())[0]).toMatchObject({
        status: 'matched',
        byTxid: true,
        credit: { ref: 'c2' },
      });
    });

    it('does not give one credit to two payments', () => {
      const pending = [
        { id: 'p1', txid: 'TX1', amountCents: 4987, createdAt: at },
        { id: 'p2', txid: 'TX2', amountCents: 4987, createdAt: at },
      ];
      const result = matchStatement([credit('c1', 4987)], pending, new Set());
      expect(result.map((r) => r.status)).toEqual(['ambiguous', 'ambiguous']);
    });
  });
});
