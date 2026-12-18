import type { QueryRunner } from 'typeorm';
import { WidenNfeProtocolColumns1797060000000 } from './1797060000000-WidenNfeProtocolColumns';

const PROTOCOL_COLUMNS = [
  ['nfe_documents', 'protocol'],
  ['nfe_document_events', 'protocol'],
  ['nfe_inutilizations', 'protocol'],
  ['purchase_notes', 'awareness_protocol'],
  ['purchase_notes', 'manifestation_protocol'],
] as const;

function fakeRunner() {
  const queries: string[] = [];
  const runner = {
    connection: {
      options: { schema: 'rgnotas' },
      driver: { escape: (v: string) => `"${v}"` },
    },
    query: jest.fn((sql: string) => {
      queries.push(sql);
      return Promise.resolve(undefined);
    }),
  } as unknown as QueryRunner;
  return { runner, queries };
}

describe('WidenNfeProtocolColumns', () => {
  it('up widens every protocol column to varchar(64)', async () => {
    const { runner, queries } = fakeRunner();
    await new WidenNfeProtocolColumns1797060000000().up(runner);
    expect(queries).toEqual(
      PROTOCOL_COLUMNS.map(
        ([table, column]) =>
          `ALTER TABLE "rgnotas".${table} ALTER COLUMN ${column} TYPE varchar(64)`,
      ),
    );
  });

  it('down puts them back to varchar(20)', async () => {
    const { runner, queries } = fakeRunner();
    await new WidenNfeProtocolColumns1797060000000().down(runner);
    expect(queries).toHaveLength(PROTOCOL_COLUMNS.length);
    for (const sql of queries) expect(sql).toMatch(/TYPE varchar\(20\)$/);
  });
});
