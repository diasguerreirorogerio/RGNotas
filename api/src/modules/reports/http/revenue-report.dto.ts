import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, Matches } from 'class-validator';
import type { ReportTypeFilter } from '../domain/revenue-report';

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
}
