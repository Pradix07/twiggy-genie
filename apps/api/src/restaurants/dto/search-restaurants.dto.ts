import { VegType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { EtaQueryDto } from './eta-query.dto';

export const RESTAURANT_SORT_FIELDS = ['rating', 'priceBand', 'name'] as const;
export type RestaurantSortField = (typeof RESTAURANT_SORT_FIELDS)[number];

export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

function parseBooleanQuery(value: unknown): unknown {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

export class SearchRestaurantsDto extends EtaQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  cuisine?: string;

  @IsOptional()
  @IsEnum(VegType)
  vegType?: VegType;

  @IsOptional()
  @Transform(({ obj, key }) => parseBooleanQuery((obj as Record<string, unknown>)[key]))
  @IsBoolean()
  jainFriendly?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([1, 2, 3])
  priceBand?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(5)
  minRating?: number;

  @IsOptional()
  @Transform(({ obj, key }) => parseBooleanQuery((obj as Record<string, unknown>)[key]))
  @IsBoolean()
  openOnly?: boolean;

  /** Comma-separated canonical allergen tokens (e.g. "peanut,dairy"). */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  excludeAllergens?: string;

  @IsOptional()
  @IsIn(RESTAURANT_SORT_FIELDS)
  sortBy: RestaurantSortField = 'rating';

  @IsOptional()
  @IsIn(SORT_ORDERS)
  sortOrder: SortOrder = 'desc';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}
