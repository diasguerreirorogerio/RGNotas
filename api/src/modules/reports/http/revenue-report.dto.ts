import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, Matches } from 'class-validator';
import type { ReportTypeFilter } from '../domain/revenue-report';
import {
  PRODUCT_ANNEXES,
  SERVICE_ANNEXES,
  type ProductAnnex,
  type ServiceAnnex,
} from '../domain/simples-estimate';

export class RevenueReportQuery {
  @ApiProperty({
    example: '2026-01-01',
    description: 'First day (America/Sao_Paulo).',
  })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from!: string;

  @ApiProperty({ example: '2026-12-31', description: 'Last day, inclusive.' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Only this company.' })
  @IsOptional()
  @IsUUID()
  companyId?: string;

  @ApiPropertyOptional({ enum: ['all', 'nfse', 'nfe', 'nfce'], default: 'all' })
  @IsOptional()
  @IsIn(['all', 'nfse', 'nfe', 'nfce'])
  type?: ReportTypeFilter;

  @ApiPropertyOptional({
    enum: SERVICE_ANNEXES,
    default: 'III',
    description: 'Simples Nacional annex of the services (DAS estimate).',
  })
  @IsOptional()
  @IsIn(SERVICE_ANNEXES)
  serviceAnnex?: ServiceAnnex;

  @ApiPropertyOptional({
    enum: PRODUCT_ANNEXES,
    default: 'I',
    description:
      'Simples Nacional annex of the goods: I commerce, II industry.',
  })
  @IsOptional()
  @IsIn(PRODUCT_ANNEXES)
  productAnnex?: ProductAnnex;
}
