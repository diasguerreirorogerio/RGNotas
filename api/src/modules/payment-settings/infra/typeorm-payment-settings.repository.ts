import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  EMPTY_PAYMENT_SETTINGS,
  PaymentSettingsRepository,
  type StoredPaymentSettings,
} from '../domain/payment-settings';
import { PlatformPaymentSettingsOrmEntity } from './platform-payment-settings.orm-entity';

const ROW_ID = 1;

@Injectable()
export class TypeOrmPaymentSettingsRepository extends PaymentSettingsRepository {
  constructor(
    @InjectRepository(PlatformPaymentSettingsOrmEntity)
    private readonly rows: Repository<PlatformPaymentSettingsOrmEntity>,
  ) {
    super();
  }

  async load(): Promise<StoredPaymentSettings> {
    const row = await this.rows.findOne({ where: { id: ROW_ID } });
    if (!row) return { ...EMPTY_PAYMENT_SETTINGS };
    const { id: _id, ...settings } = row;
    return settings;
  }

  async save(
    patch: Partial<StoredPaymentSettings>,
    updatedByEmail: string | null,
  ): Promise<void> {
    // Only the keys present in the patch change; undefined keeps the stored value.
    const values = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined),
    );
    await this.rows.upsert(
      { ...values, id: ROW_ID, updatedAt: new Date(), updatedByEmail },
      ['id'],
    );
  }
}
