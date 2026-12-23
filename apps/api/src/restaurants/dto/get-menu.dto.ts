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
import { SORT_ORDERS, type SortOrder } from './search-restaurants.dto';

export const MENU_SORT_FIELDS = ['name', 'price', 'rating', 'spiceLevel', 'prepMinutes'] as const;
export type MenuSortField = (typeof MENU_SORT_FIELDS)[number];

function parseBooleanQuery(value: unknown): unknown {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

export class GetMenuDto extends EtaQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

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
  @Min(0)
  @Max(5)
  maxSpiceLevel?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(5)
  minRating?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  maxPriceInr?: number;

  @IsOptional()
  @Transform(({ obj, key }) => parseBooleanQuery((obj as Record<string, unknown>)[key]))
  @IsBoolean()
  availableOnly?: boolean;

  /** Comma-separated canonical allergen tokens (e.g. "peanut,dairy"). */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  excludeAllergens?: string;

  @IsOptional()
  @IsIn(MENU_SORT_FIELDS)
  sortBy: MenuSortField = 'name';

  @IsOptional()
  @IsIn(SORT_ORDERS)
  sortOrder: SortOrder = 'asc';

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
  limit = 25;
}
