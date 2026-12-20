import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { NcmEntry } from '../../domain/fiscal/ncm-catalog.port';
import { FileNcmCatalog } from './ncm-catalog';

/** `scripts/update-ncm.mjs` on a local file only: no network, a tiny fake of the Siscomex JSON. */
const SCRIPT = resolve(__dirname, '../../../../../../scripts/update-ncm.mjs');

const SISCOMEX = {
  Data_Ultima_Atualizacao_NCM: 'Vigente em 01/12/2026',
  Ato: 'Resolução Gecex nº 0/2026',
  Nomenclaturas: [
    {
      Codigo: '61',
      Descricao: 'Vestuário de malha',
      Data_Inicio: '01/04/2022',
      Data_Fim: '31/12/9999',
    },
    {
      Codigo: '61.09',
      Descricao: 'Camisetas, incluindo as interiores, de malha.',
      Data_Inicio: '01/04/2022',
      Data_Fim: '31/12/9999',
    },
    {
      Codigo: '6109.10.00',
      Descricao: '- De algodão',
      Data_Inicio: '01/04/2022',
      Data_Fim: '31/12/9999',
    },
    {
      Codigo: '6109.90.00',
      Descricao: '- <i>De outras matérias têxteis</i>',
      Data_Inicio: '01/04/2022',
      Data_Fim: '31/12/9999',
    },
    {
      Codigo: '09.01',
      Descricao: 'Café',
      Data_Inicio: '01/04/2022',
      Data_Fim: '31/12/9999',
    },
    {
      Codigo: '0901.21.00',
      Descricao: '-- Não descafeinado',
      Data_Inicio: '01/04/2022',
      Data_Fim: '31/03/2026',
    },
  ],
};

function build(): string {
  const work = mkdtempSync(join(tmpdir(), 'ncm-script-'));
  const json = join(work, 'ncm.json');
  writeFileSync(json, JSON.stringify(SISCOMEX));
  const out = join(work, 'out');
  const stdout = execFileSync('node', [SCRIPT, '--out', out, json], {
    encoding: 'utf8',
  });
  expect(stdout).toContain('3 NCM');
  return out;
}

describe('NCM catalog', () => {
  it('searches the Siscomex table by code or by words, ignoring accents', async () => {
    const catalog = new FileNcmCatalog(build(), '/nonexistent');
    const byCode = await catalog.search('6109', 10);
    expect(byCode).toMatchObject({ status: 'ok', source: 'siscomex' });
    expect(byCode.items.map((i: NcmEntry) => i.code)).toEqual([
      '61091000',
      '61099000',
    ]);
    const byWords = await catalog.search('camiseta algodao', 10);
    expect(byWords.items).toEqual([
      {
        code: '61091000',
        description: 'De algodão',
        heading: 'Camisetas, incluindo as interiores, de malha.',
        validFrom: '2022-04-01',
        validTo: '9999-12-31',
      },
    ]);
    expect((await catalog.search('6109.90.00', 10)).items[0].description).toBe(
      'De outras matérias têxteis',
    );
  });

  it('tells a valid, an expired and an unknown NCM apart', async () => {
    const catalog = new FileNcmCatalog(build(), '/nonexistent');
    expect((await catalog.check('6109.10.00', '2026-12-20')).status).toBe(
      'valid',
    );
    expect((await catalog.check('09012100', '2026-12-20')).status).toBe(
      'expired',
    );
    expect((await catalog.check('12345678', '2026-12-20')).status).toBe(
      'not_found',
    );
  });

  it('uses the descriptions of an IBPT table when there is no NCM table, and says when there is neither', async () => {
    const ibpt = mkdtempSync(join(tmpdir(), 'ncm-ibpt-'));
    mkdirSync(ibpt, { recursive: true });
    writeFileSync(
      join(ibpt, 'ibpt-GO.json.gz'),
      gzipSync(
        JSON.stringify({
          uf: 'GO',
          version: '26.2.A',
          source: 'IBPT',
          validFrom: '2026-11-01',
          validTo: '2027-01-31',
          rows: [
            ['61091000', '', '0', 'Camisetas de algodão', '1', '1', '1', '0'],
            ['61091000', '01', '0', 'Ex 01', '1', '1', '1', '0'],
            ['01012100', '', '1', 'Serviço', '1', '1', '1', '0'],
          ],
        }),
      ),
    );
    const fallback = new FileNcmCatalog('/nonexistent', ibpt);
    expect(await fallback.search('camiseta', 10)).toEqual({
      status: 'ok',
      source: 'ibpt',
      updatedAt: '26.2.A',
      items: [
        {
          code: '61091000',
          description: 'Camisetas de algodão',
          heading: null,
          validFrom: null,
          validTo: null,
        },
      ],
    });
    const none = new FileNcmCatalog('/nonexistent', '/nonexistent');
    expect(await none.search('camiseta', 10)).toEqual({
      status: 'unavailable',
      items: [],
    });
    expect((await none.check('61091000', '2026-12-20')).status).toBe(
      'unavailable',
    );
  });
});
