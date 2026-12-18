import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Versions below these have a known security hole that reaches RGNotas through a dependency we
 * do not control directly. The floor is held by `resolutions` in package.json; this test fails if
 * a lockfile change or a removed resolution brings an old copy back.
 */
const FLOORS: Record<string, { min: string; why: string }> = {
  // exceljs 4.4 asks for unzipper ^0.10; below 0.12.5 an archive can write outside the target
  // folder (Zip Slip, GHSA "Sibling-Prefix Path Validation Bypass").
  unzipper: { min: '0.12.5', why: 'Zip Slip' },
};

const parse = (version: string) =>
  version.split('.').map((part) => Number.parseInt(part, 10));

function atLeast(version: string, min: string): boolean {
  const [a, b] = [parse(version), parse(min)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const [x, y] = [a[i] ?? 0, b[i] ?? 0];
    if (x !== y) return x > y;
  }
  return true;
}

/** Every copy yarn installed: the top-level one and any nested under another package. */
function installedVersions(name: string): string[] {
  const lines = readFileSync(
    join(__dirname, '../../../yarn.lock'),
    'utf8',
  ).split('\n');
  const versions: string[] = [];
  lines.forEach((line, i) => {
    const header = line.startsWith('"') ? line.slice(1) : line;
    const next = lines[i + 1] ?? '';
    if (!header.startsWith(`${name}@`) || !next.startsWith('  version "'))
      return;
    versions.push(next.slice('  version "'.length, next.lastIndexOf('"')));
  });
  return versions;
}

describe('dependency floors', () => {
  it.each(Object.entries(FLOORS))(
    '%s is at least the safe version',
    (name, { min, why }) => {
      const versions = installedVersions(name);
      expect(versions.length).toBeGreaterThan(0);
      for (const version of versions)
        expect({ name, version, ok: atLeast(version, min), why }).toEqual({
          name,
          version,
          ok: true,
          why,
        });
    },
  );

  it('the installed unzipper matches the lockfile', () => {
    const pkg = join(
      dirname(require.resolve('unzipper/package.json')),
      'package.json',
    );
    const { version } = JSON.parse(readFileSync(pkg, 'utf8')) as {
      version: string;
    };
    expect(atLeast(version, FLOORS.unzipper.min)).toBe(true);
  });

  it('compares versions number by number', () => {
    expect(atLeast('0.12.5', '0.12.5')).toBe(true);
    expect(atLeast('0.12.10', '0.12.5')).toBe(true);
    expect(atLeast('0.10.14', '0.12.5')).toBe(false);
    expect(atLeast('1.0.0', '0.12.5')).toBe(true);
  });
});
