import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  PlanCatalogRepository,
  type PlanCatalogChanges,
  type PlanCatalogRow,
} from '../domain/plan-catalog.repository';
import { PlanOrmEntity } from './plan.orm-entity';

const toRow = (e: PlanOrmEntity): PlanCatalogRow => ({
  slug: e.slug,
  name: e.name,
  description: e.description,
  monthlyPriceCents: e.monthlyPriceCents,
  annualMonthlyCents: e.annualMonthlyCents,
  monthlyCreditAllowance: e.monthlyCreditAllowance,
  maxActiveCompanies: e.maxActiveCompanies,
  dailyLimit: e.dailyLimit,
  supportTier: e.supportTier,
  active: e.active,
  sellable: e.sellable,
  visibility: e.visibility,
  featured: e.featured,
  sortOrder: e.sortOrder,
  priceVersion: e.priceVersion,
});

@Injectable()
export class TypeOrmPlanCatalogRepository implements PlanCatalogRepository {
  constructor(
    @InjectRepository(PlanOrmEntity)
    private readonly repo: Repository<PlanOrmEntity>,
  ) {}

  async list(): Promise<PlanCatalogRow[]> {
    return (await this.repo.find({ order: { sortOrder: 'ASC' } })).map(toRow);
  }

  async find(slug: string): Promise<PlanCatalogRow | null> {
    const entity = await this.repo.findOne({ where: { slug } });
    return entity ? toRow(entity) : null;
  }

  async insert(row: PlanCatalogRow): Promise<boolean> {
    const result = await this.repo
      .createQueryBuilder()
      .insert()
      .values({ id: randomUUID(), ...row })
      .onConflict('("slug") DO NOTHING')
      .returning(['id'])
      .execute();
    return (result.raw as unknown[]).length > 0;
  }

  async update(slug: string, changes: PlanCatalogChanges): Promise<void> {
    if (Object.keys(changes).length === 0) return;
    await this.repo.update({ slug }, changes);
  }
}
