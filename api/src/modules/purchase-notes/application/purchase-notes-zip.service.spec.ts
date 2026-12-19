import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { buffer } from 'node:stream/consumers';
import { inflateRawSync } from 'node:zlib';
import {
  KEY_A,
  KEY_B,
  procNFe,
  resNFe,
} from '../../../../test/fixtures/nfe/distribution';
import {
  readResNFe,
  summaryOfProcNFe,
} from '@/infra/external/nfe/sefaz/dfe-distribution';
import type { NoteScope } from '../domain/purchase-note';
import { MemoryPurchaseNotesRepository } from '../testing/memory-purchase-notes';
import {
  parseSelection,
  PurchaseNotesZipService,
  summaryCsv,
  ZIP_MAX_IDS,
  type ZipRequest,
} from './purchase-notes-zip.service';

const scope: NoteScope = {
  tenantId: 't-1',
  environment: 'test',
  companyId: 'c-1',
};

/** The names and contents of a ZIP written by archiver (stored or deflated entries). */
function unzip(zip: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let at = 0;
  while (zip.readUInt32LE(at) === 0x04034b50) {
    const method = zip.readUInt16LE(at + 8);
    const nameLength = zip.readUInt16LE(at + 26);
    const extraLength = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 30, at + 30 + nameLength);
    const start = at + 30 + nameLength + extraLength;
    // archiver streams with a data descriptor: find the next header (or the central directory).
    let end = start;
    while (
      end < zip.length - 4 &&
      zip.readUInt32LE(end) !== 0x08074b50 &&
      zip.readUInt32LE(end) !== 0x04034b50 &&
      zip.readUInt32LE(end) !== 0x02014b50
    )
      end++;
    const raw = zip.subarray(start, end);
    files.set(
      name,
      (method === 8 ? inflateRawSync(raw) : raw).toString('utf8'),
    );
    at = zip.readUInt32LE(end) === 0x08074b50 ? end + 16 : end;
  }
  return files;
}

async function seed(repository: MemoryPurchaseNotesRepository) {
  await repository.upsert(scope, readResNFe(resNFe())!, '1', null);
  await repository.upsert(
    scope,
    summaryOfProcNFe(procNFe({ key: KEY_B }))!,
    '2',
    procNFe({ key: KEY_B }),
  );
  await repository.upsert(
    { ...scope, companyId: 'c-2' },
    summaryOfProcNFe(procNFe())!,
    '3',
    procNFe(),
  );
}

describe('parseSelection', () => {
  it('takes the marked notes, once each', () => {
    const id = '7d3c6a2e-1f6b-4c8e-9a1d-2b3c4d5e6f70';
    expect(parseSelection({ ids: [id, id] })).toEqual({ ids: [id] });
  });

  it('a period counts both days in São Paulo time', () => {
    expect(parseSelection({ from: '2026-12-01', to: '2026-12-31' })).toEqual({
      from: new Date('2026-12-01T03:00:00Z'),
      to: new Date('2027-01-01T03:00:00Z'),
    });
  });

  it.each<[ZipRequest, string]>([
    [{}, 'nothing'],
    [{ from: '2026-12-31', to: '2026-12-01' }, 'end before start'],
    [{ from: '2025-01-01', to: '2026-12-31' }, 'more than 366 days'],
    [{ from: '2026-02-30', to: '2026-03-01' }, 'not a day'],
    [{ ids: ['x'] }, 'not an id'],
    [
      {
        ids: Array.from(
          { length: ZIP_MAX_IDS + 1 },
          (_, i) => `7d3c6a2e-1f6b-4c8e-9a1d-${String(i).padStart(12, '0')}`,
        ),
      },
      'too many ids',
    ],
  ])('refuses %j (%s)', (request, _why) => {
    expect(() => parseSelection(request)).toThrow(UnprocessableEntityException);
  });
});

describe('summaryCsv', () => {
  it('opens with a BOM, uses semicolons and never lets a cell run as a formula', () => {
    const csv = summaryCsv([
      {
        id: 'n',
        tenantId: 't',
        environment: 'test',
        companyId: 'c',
        accessKey: KEY_A,
        nsu: null,
        issuerTaxId: '11222333000181',
        issuerName: '=HYPERLINK("x"); Cia',
        issuedAt: new Date('2026-12-10T12:15:00Z'),
        totalAmount: '273.33',
        status: 'cancelled',
        hasFullXml: false,
        awarenessSentAt: null,
        manifestation: 'not_done',
        manifestationAt: null,
        manifestationReason: null,
        importedAt: null,
        stockAddedAt: null,
        xmlRequestedAt: null,
        xmlRequestError: null,
        createdAt: new Date(),
      },
    ]);
    expect(csv.startsWith('\uFEFFchave;fornecedor_cnpj;')).toBe(true);
    expect(csv).toContain(
      `${KEY_A};11222333000181;"'=HYPERLINK(""x""); Cia";2026-12-10;273,33;cancelada;não;não realizada`,
    );
  });
});

describe('PurchaseNotesZipService', () => {
  it('puts the full XML of the period and a sheet of every note, of this company only', async () => {
    const repository = new MemoryPurchaseNotesRepository();
    await seed(repository);
    const zip = await new PurchaseNotesZipService(repository).open(scope, {
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(zip).toMatchObject({
      fileName: 'notas-de-compra-2026-12-01-a-2026-12-31.zip',
      notes: 2,
      xmls: 1,
    });
    const files = unzip(await buffer(zip.stream));
    expect([...files.keys()]).toEqual([
      `xml/${KEY_B}-procNFe.xml`,
      'resumo.csv',
    ]);
    expect(files.get(`xml/${KEY_B}-procNFe.xml`)).toContain('<nfeProc');
    const sheet = files.get('resumo.csv')!.split('\r\n');
    expect(sheet).toHaveLength(4);
    expect(sheet[1]).toContain(`${KEY_A};`);
    expect(sheet[1]).toContain(';não;');
    expect(sheet[2]).toContain(';sim;');
  });

  it('takes only the marked notes', async () => {
    const repository = new MemoryPurchaseNotesRepository();
    await seed(repository);
    const marked = repository.notes.find((n) => n.accessKey === KEY_B)!;
    const zip = await new PurchaseNotesZipService(repository).open(scope, {
      ids: [marked.id],
    });
    expect(zip).toMatchObject({
      fileName: 'notas-de-compra-1.zip',
      notes: 1,
      xmls: 1,
    });
  });

  it('a selection with no note is a 404', async () => {
    const repository = new MemoryPurchaseNotesRepository();
    await seed(repository);
    await expect(
      new PurchaseNotesZipService(repository).open(scope, {
        from: '2025-01-01',
        to: '2025-01-31',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
