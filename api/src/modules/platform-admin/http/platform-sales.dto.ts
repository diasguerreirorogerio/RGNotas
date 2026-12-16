import { IsIn, IsOptional, Matches } from 'class-validator';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export class PlatformSalesQueryDto {
  /** First day (YYYY-MM-DD, Brasília). Default: 29 days before `to`. */
  @IsOptional()
  @Matches(DAY)
  from?: string;

  /** Last day, included (YYYY-MM-DD, Brasília). Default: today. */
  @IsOptional()
  @Matches(DAY)
  to?: string;

  /** Default: by day up to 92 days, by month above. */
  @IsOptional()
  @IsIn(['day', 'month'])
  group?: 'day' | 'month';
}
