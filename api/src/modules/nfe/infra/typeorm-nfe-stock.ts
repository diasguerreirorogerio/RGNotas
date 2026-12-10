import { Injectable, Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { TypeOrmRepositoryHelper } from '@/infra/persistence/typeorm/typeorm-repository.helper';
import { ProductStockMovementOrmEntity } from '@/modules/service-favorites/infra/product-stock-movement.orm-entity';
import { ServiceFavoriteOrmEntity } from '@/modules/service-favorites/infra/service-favorite.orm-entity';
import type { NfeDocumentProps } from '../domain/nfe-document';
import type { NfeStatus } from '../domain/nfe-status';
import {
  NfeStockPort,
  STOCK_BACK_STATUSES,
  STOCK_OUT_STATUSES,
} from '../domain/nfe-stock.port';

interface Outstanding {
  product_id: string;
  n_item: number;
  net: string;
}

/**
 * Matches each item to a tracked product of the company (same code, then same GTIN, then same
 * description) and records the movement. The balance of the note's own movements says whether it
 * already took the goods out, so a repeated state never counts twice.
 */
@Injectable()
export class TypeormNfeStock extends NfeStockPort {
  private readonly logger = new Logger(TypeormNfeStock.name);

  constructor(private readonly db: TypeOrmRepositoryHelper) {
    super();
  }

  async settle(document: NfeDocumentProps, to: NfeStatus): Promise<void> {
    if (!STOCK_OUT_STATUSES.has(to) && !STOCK_BACK_STATUSES.has(to)) return;
    const manager = this.db.manager();
    const inTransaction = manager.queryRunner?.isTransactionActive === true;
    // A savepoint keeps a stock problem from aborting the fiscal transition.
    if (inTransaction) await manager.query('SAVEPOINT nfe_stock');
    try {
      await this.apply(manager, document, to);
      if (inTransaction) await manager.query('RELEASE SAVEPOINT nfe_stock');
    } catch (error) {
      if (inTransaction) await manager.query('ROLLBACK TO SAVEPOINT nfe_stock');
      this.logger.warn(
        `Could not update the stock of NF-e ${document.id}: ${String(error)}`,
      );
    }
  }

  private products(manager: EntityManager): string {
    return manager.connection.getMetadata(ServiceFavoriteOrmEntity).tablePath;
  }

  private movements(manager: EntityManager): string {
    return manager.connection.getMetadata(ProductStockMovementOrmEntity)
      .tablePath;
  }

  private async apply(
    manager: EntityManager,
    document: NfeDocumentProps,
    to: NfeStatus,
  ): Promise<void> {
    const outstanding = await manager.query<Outstanding[]>(
      `SELECT product_id, n_item, SUM(quantity) AS net FROM ${this.movements(manager)}
       WHERE nfe_document_id = $1 AND tenant_id = $2 GROUP BY product_id, n_item HAVING SUM(quantity) <> 0`,
      [document.id, document.tenantId],
    );
    if (STOCK_OUT_STATUSES.has(to)) {
      if (outstanding.length > 0) return;
      for (const item of document.items)
        await this.takeOut(manager, document, item);
      return;
    }
    for (const line of outstanding)
      await this.giveBack(manager, document, line);
  }

  private async takeOut(
    manager: EntityManager,
    document: NfeDocumentProps,
    item: NfeDocumentProps['items'][number],
  ): Promise<void> {
    const table = this.products(manager);
    const rows = await manager.query<
      Array<{ id: string; stock_quantity: string }>
    >(
      `UPDATE ${table} SET stock_quantity = stock_quantity - $5
       WHERE id = (
         SELECT id FROM ${table}
         WHERE tenant_id = $1 AND company_id = $2 AND kind = 'product' AND stock_quantity IS NOT NULL
           AND ((code <> '' AND code = $3) OR (gtin IS NOT NULL AND gtin = $4) OR lower(description) = lower($6))
         ORDER BY (code <> '' AND code = $3) DESC, (gtin IS NOT NULL AND gtin = $4) DESC, created_at
         LIMIT 1
       )
       RETURNING id, stock_quantity`,
      [
        document.tenantId,
        document.companyId,
        item.code,
        item.gtin,
        item.quantity,
        item.description,
      ],
    );
    const product = this.first(rows);
    if (!product) return;
    await this.record(manager, document, {
      productId: product.id,
      nItem: item.nItem,
      kind: 'sale',
      quantity: `-${item.quantity}`,
      balance: product.stock_quantity,
    });
  }

  private async giveBack(
    manager: EntityManager,
    document: NfeDocumentProps,
    line: Outstanding,
  ): Promise<void> {
    const back = (-Number(line.net)).toFixed(4);
    const rows = await manager.query<
      Array<{ id: string; stock_quantity: string }>
    >(
      `UPDATE ${this.products(manager)} SET stock_quantity = stock_quantity + $3
       WHERE id = $1 AND tenant_id = $2 AND stock_quantity IS NOT NULL RETURNING id, stock_quantity`,
      [line.product_id, document.tenantId, back],
    );
    const product = this.first(rows);
    // A product no longer tracked keeps no balance to give back to.
    if (!product) return;
    await this.record(manager, document, {
      productId: product.id,
      nItem: line.n_item,
      kind: 'sale_reversal',
      quantity: back,
      balance: product.stock_quantity,
    });
  }

  /** UPDATE ... RETURNING resolves to [rows, affected] in the pg driver. */
  private first<T>(rows: T[] | [T[], number]): T | undefined {
    const list = (Array.isArray(rows[0]) ? rows[0] : rows) as T[];
    return list[0];
  }

  private record(
    manager: EntityManager,
    document: NfeDocumentProps,
    movement: {
      productId: string;
      nItem: number;
      kind: 'sale' | 'sale_reversal';
      quantity: string;
      balance: string;
    },
  ): Promise<unknown> {
    const label = document.model === 65 ? 'NFC-e' : 'NF-e';
    const note = document.number
      ? `${label} ${document.number}${movement.kind === 'sale_reversal' ? ' cancelada ou recusada' : ''}`
      : label;
    return manager.query(
      `INSERT INTO ${this.movements(manager)} (tenant_id, company_id, product_id, kind, quantity, balance_after, nfe_document_id, n_item, note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        document.tenantId,
        document.companyId,
        movement.productId,
        movement.kind,
        movement.quantity,
        movement.balance,
        document.id,
        movement.nItem,
        note,
      ],
    );
  }
}
