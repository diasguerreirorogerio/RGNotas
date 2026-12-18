import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { IServiceFavoriteRepository } from '../domain/service-favorite';
import { buildInventory, endOfDay } from '../domain/inventory';
import type { Inventory } from '../domain/inventory';
import type {
  FavoriteKind,
  NewServiceFavorite,
  ProductPricing,
  ServiceFavorite,
  StockAdjustment,
  StockMovement,
} from '../domain/service-favorite';

export const STOCK_MOVEMENTS_LIMIT = 50;

const notFound = () =>
  new NotFoundException({
    code: 'SERVICE_FAVORITE_NOT_FOUND',
    message: 'Favorite not found',
  });

export const MAX_FAVORITES_PER_COMPANY = 50;
export const MAX_PRODUCTS_PER_COMPANY = 500;

@Injectable()
export class ServiceFavoritesService {
  constructor(private readonly favorites: IServiceFavoriteRepository) {}

  list(
    companyId: string,
    tenantId: string,
    kind: FavoriteKind = 'service',
  ): Promise<ServiceFavorite[]> {
    return this.favorites.list(companyId, tenantId, kind);
  }

  async create(
    companyId: string,
    tenantId: string,
    input: NewServiceFavorite,
  ): Promise<ServiceFavorite> {
    const kind = input.kind ?? 'service';
    const existing = await this.favorites.list(companyId, tenantId, kind);
    if (kind === 'product') {
      // The same description updates the saved product, so it never counts as a new one.
      const key = input.description.toLowerCase();
      const isNew = !existing.some((p) => p.description.toLowerCase() === key);
      if (isNew && existing.length >= MAX_PRODUCTS_PER_COMPANY)
        throw new ConflictException({
          code: 'PRODUCT_FAVORITES_LIMIT',
          message: `A company can have up to ${MAX_PRODUCTS_PER_COMPANY} saved products`,
        });
    } else if (existing.length >= MAX_FAVORITES_PER_COMPANY)
      throw new ConflictException({
        code: 'SERVICE_FAVORITES_LIMIT',
        message: `A company can have up to ${MAX_FAVORITES_PER_COMPANY} favorite services`,
      });
    return this.favorites.create(companyId, tenantId, input);
  }

  async delete(id: string, companyId: string, tenantId: string): Promise<void> {
    const removed = await this.favorites.delete(id, companyId, tenantId);
    if (!removed) throw notFound();
  }

  /** Sets the counted stock of a product (a movement records the difference). */
  async adjustStock(
    id: string,
    companyId: string,
    tenantId: string,
    adjustment: StockAdjustment,
  ): Promise<ServiceFavorite> {
    const product = await this.favorites.adjustStock(
      id,
      companyId,
      tenantId,
      adjustment,
    );
    if (!product) throw notFound();
    return product;
  }

  /** Sets the unit cost and the sale price of a product. */
  async setPricing(
    id: string,
    companyId: string,
    tenantId: string,
    pricing: ProductPricing,
  ): Promise<ServiceFavorite> {
    const product = await this.favorites.setPricing(
      id,
      companyId,
      tenantId,
      pricing,
    );
    if (!product) throw notFound();
    return product;
  }

  /** What was on hand at the end of a day (YYYY-MM-DD, America/Sao_Paulo), valued at the unit costs saved today. */
  async inventory(
    companyId: string,
    tenantId: string,
    date: string,
    now: Date = new Date(),
  ): Promise<Inventory> {
    const asOf = endOfDay(date, now);
    return buildInventory(
      date,
      asOf,
      await this.favorites.stockAt(companyId, tenantId, asOf),
    );
  }

  async stockMovements(
    id: string,
    companyId: string,
    tenantId: string,
  ): Promise<StockMovement[]> {
    const movements = await this.favorites.stockMovements(
      id,
      companyId,
      tenantId,
      STOCK_MOVEMENTS_LIMIT,
    );
    if (!movements) throw notFound();
    return movements;
  }
}
