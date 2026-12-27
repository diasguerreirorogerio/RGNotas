// Gera src/nfse/_rtc-schemas.generated.ts a partir dos XSDs em schemas/<pasta>/.
// Uso: node scripts/generate-schemas.mjs   (rode de novo quando uma Nota Técnica trouxer XSD novo)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Cada bundle exportado e a pasta de XSDs de onde ele vem. */
const BUNDLES = [
  ['RTC_V1_01_SCHEMAS', '1.01'],
  ['RTC_NT009_R1_SCHEMAS', '1.01-prodrest-20261124'],
  ['RTC_V1_02_SCHEMAS', '1.02-20261208'],
];

const escape = (text) => text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');

let out = `// AUTO-GENERATED from schemas/*/*.xsd by scripts/generate-schemas.mjs.
// Do not edit by hand. Regenerate when a new Nota Técnica updates the XSDs.

export interface RtcSchemaFile {
  readonly fileName: string;
  readonly contents: string;
}
`;
for (const [name, folder] of BUNDLES) {
  const dir = join(root, 'schemas', folder);
  const files = readdirSync(dir).filter((f) => f.endsWith('.xsd')).sort();
  out += `\nexport const ${name}: readonly RtcSchemaFile[] = [\n`;
  for (const file of files) {
    const contents = readFileSync(join(dir, file), 'utf8');
    out += `  {\n    fileName: ${JSON.stringify(file)},\n    contents: \`${escape(contents)}\`,\n  },\n`;
  }
  out += '];\n';
}
writeFileSync(join(root, 'src/nfse/_rtc-schemas.generated.ts'), out);
