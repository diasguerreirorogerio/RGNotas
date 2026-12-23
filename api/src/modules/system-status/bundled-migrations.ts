import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { newestMigration } from './build-info';

/** The migrations shipped in this build (not the ones applied to the database). */
@Injectable()
export class BundledMigrations {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  newest(): string | null {
    return newestMigration(
      this.dataSource.migrations.map((m) => m.name ?? m.constructor.name),
    );
  }
}
