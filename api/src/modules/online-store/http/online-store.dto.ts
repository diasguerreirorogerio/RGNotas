import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';

export class ConnectOnlineStoreDto {
  @IsUUID()
  companyId!: string;

  /** The store's id at Nuvemshop (digits). */
  @IsString()
  @Matches(/^\d{1,20}$/)
  storeId!: string;

  /** The access token the Nuvemshop app received when installed in the store. */
  @IsString()
  @Length(10, 500)
  accessToken!: string;

  /** The app's secret, which signs the webhooks. */
  @IsString()
  @Length(10, 500)
  appSecret!: string;
}

export class ListOnlineOrdersQueryDto {
  @IsOptional()
  @IsIn(['pending', 'invoiced', 'ignored'])
  status?: 'pending' | 'invoiced' | 'ignored';
}

export class SetOnlineOrderStatusDto {
  @IsIn(['pending', 'ignored'])
  status!: 'pending' | 'ignored';
}

export class LinkOnlineOrderNoteDto {
  @IsUUID()
  documentId!: string;
}
