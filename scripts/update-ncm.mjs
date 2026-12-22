#!/usr/bin/env node
// Rebuilds the NCM table that RGNotas searches when a product is registered. It reads the official
// JSON of the Nomenclatura Comum do Mercosul from a LOCAL file (no network) and writes one compact
// file, `ncm.json.gz`, in api/src/modules/nfe/infra/ncm/data.
//
// Use:  node scripts/update-ncm.mjs [--out <folder>] <json>
//   - Download the JSON at the Portal Único Siscomex ("Tabela NCM vigente", Classificação fiscal →
//     Nomenclatura → Download → JSON). It has `Data_Ultima_Atualizacao_NCM`, `Ato` and `Nomenclaturas`,
//     each with `Codigo` ("0101.21.00"), `Descricao`, `Data_Inicio` and `Data_Fim` (DD/MM/YYYY).
//   - Only the 8-digit codes (the ones a NF-e item takes) are kept, each with its description and the
//     description of its position (4 digits), so "-- Outros" still says what it is.
// The output is always the same for the same input (sorted rows, fixed header).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = fileURLToPath(new URL('.', import.meta.url));
const DEFAULT_OUT = resolve(here, '../api/src/modules/nfe/infra/ncm/data');

/** "31/12/9999" → "9999-12-31"; anything else → "". */
export function isoDate(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value ?? '').trim());
  return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
}

/** Leading dashes and spaces of a description ("-- Outros" → "Outros"). */
export function cleanDescription(value) {
  return String(value ?? '').replace(/<[^>]*>/g, '').replace(/^[\s\-–]+/, '').replace(/\s+/g, ' ').trim();
}

export function buildNcmFile(json) {
  const items = Array.isArray(json?.Nomenclaturas) ? json.Nomenclaturas : [];
  const headings = new Map();
  const rows = [];
  for (const item of items) {
    const code = String(item.Codigo ?? '').replace(/\D/g, '');
    if (code.length === 4) headings.set(code, cleanDescription(item.Descricao));
  }
  for (const item of items) {
    const code = String(item.Codigo ?? '').replace(/\D/g, '');
    if (code.length !== 8) continue;
    rows.push([code, cleanDescription(item.Descricao), headings.get(code.slice(0, 4)) ?? '', isoDate(item.Data_Inicio), isoDate(item.Data_Fim)]);
  }
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return {
    source: 'Siscomex - Nomenclatura Comum do Mercosul',
    updatedAt: String(json?.Data_Ultima_Atualizacao_NCM ?? ''),
    act: String(json?.Ato ?? ''),
    rows,
  };
}

function main(argv) {
  let out = DEFAULT_OUT;
  const files = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') out = resolve(argv[++i]);
    else files.push(argv[i]);
  }
  if (files.length !== 1) {
    console.error('Use: node scripts/update-ncm.mjs [--out <folder>] <json>');
    process.exit(1);
  }
  const file = buildNcmFile(JSON.parse(readFileSync(files[0], 'utf8')));
  if (file.rows.length === 0) {
    console.error('No 8-digit NCM found in the file: is it the JSON of the Siscomex?');
    process.exit(1);
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'ncm.json.gz'), gzipSync(JSON.stringify(file)));
  console.log(`ncm.json.gz: ${file.rows.length} NCM (${file.updatedAt || 'no date'})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
