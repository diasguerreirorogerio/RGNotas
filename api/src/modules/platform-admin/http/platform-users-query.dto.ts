import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CursorQuery } from '@/shared/http/pagination';
import {
  PLATFORM_USER_FILTERS,
  type PlatformUserFilter,
} from '../infra/read/platform-users.read-repository';

export class PlatformUsersQuery extends CursorQuery {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    return value.trim() || undefined;
  })
  @IsString()
  @MaxLength(100)
  search?: string;

  /** Narrows the list: accounts without a company, without a valid certificate, idle, etc. */
  @IsOptional()
  @IsIn(PLATFORM_USER_FILTERS)
  filter?: PlatformUserFilter;
}
