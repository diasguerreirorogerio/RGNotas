import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { permissionsForTenantRole } from './domain/permission';
import { REQUIRED_TENANT_PERMISSION } from './require-permission.decorator';

const SRC = join(__dirname, '..', '..');
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });

type Ctor = { name: string; prototype: Record<string, unknown> };

/** Every route that declares a tenant permission: controller, handler, HTTP method and the permissions. */
function routes() {
  const found: {
    route: string;
    method: RequestMethod;
    permissions: string[];
  }[] = [];
  for (const file of walk(SRC).filter((f) => f.endsWith('.controller.ts'))) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as Record<string, unknown>;
    for (const value of Object.values(mod)) {
      if (typeof value !== 'function') continue;
      const cls = value as unknown as Ctor;
      if (Reflect.getMetadata(PATH_METADATA, cls) === undefined) continue;
      const classPermission = Reflect.getMetadata(
        REQUIRED_TENANT_PERMISSION,
        cls,
      ) as string | string[] | undefined;
      for (const name of Object.getOwnPropertyNames(cls.prototype)) {
        const handler = cls.prototype[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as
          RequestMethod | undefined;
        if (method === undefined) continue;
        const permission =
          (Reflect.getMetadata(REQUIRED_TENANT_PERMISSION, handler) as
            string | string[] | undefined) ?? classPermission;
        if (!permission) continue;
        found.push({
          route: `${cls.name}.${name}`,
          method,
          permissions: Array.isArray(permission) ? permission : [permission],
        });
      }
    }
  }
  return found;
}

/** POSTs that only read: a signed link to download the PDF/XML the person can already see. */
const READ_ONLY_POSTS = new Set(['InvoiceController.getDownloadUrl']);

describe('papel contador (accountant)', () => {
  const accountant = permissionsForTenantRole('accountant');

  it('só tem permissões de leitura', () => {
    expect(accountant.sort()).toEqual([
      'nfe.documents.view',
      'nfse.companies.view',
      'nfse.invoices.view',
    ]);
  });

  it('não alcança nenhuma rota que muda dados (só GET)', () => {
    const all = routes();
    expect(all.length).toBeGreaterThan(50);
    const reachable = all.filter((r) =>
      r.permissions.some((p) => accountant.includes(p as never)),
    );
    expect(reachable.length).toBeGreaterThan(10);
    const writes = reachable
      .filter(
        (r) => r.method !== RequestMethod.GET && !READ_ONLY_POSTS.has(r.route),
      )
      .map((r) => `${RequestMethod[r.method]} ${r.route}`);
    expect(writes).toEqual([]);
  });
});

describe('papel vendedor (salesperson)', () => {
  it('só alcança as rotas do aplicativo de vendas', () => {
    const salesperson = permissionsForTenantRole('salesperson');
    expect(salesperson).toEqual(['field_sales.use']);
    const reachable = routes().filter((r) =>
      r.permissions.some((p) => salesperson.includes(p as never)),
    );
    expect(reachable.length).toBeGreaterThan(5);
    expect(
      reachable.filter((r) => !r.route.startsWith('FieldSalesController.')),
    ).toEqual([]);
  });
});
