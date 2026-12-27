import { Transform } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const ALLOWED_DIETS = ['ANY', 'VEG', 'NONVEG', 'EGG', 'JAIN'] as const;

export class SuggestionsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsIn(ALLOWED_DIETS)
  diet?: (typeof ALLOWED_DIETS)[number];

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (Array.isArray(value)) return value.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
    if (typeof value === 'string') {
      return value
        .split(',')
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean);
    }
    return value;
  })
  @IsArray()
  @IsString({ each: true })
  excludeAllergens?: string[];

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value !== undefined ? Number(value) : value))
  @IsInt()
  @Min(0)
  @Max(5)
  maxSpiceLevel?: number;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value !== undefined ? Number(value) : value))
  @IsNumber()
  @Min(1)
  @Max(100_000)
  maxBudgetInr?: number;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value !== undefined ? Number(value) : value))
  @IsInt()
  @Min(1)
  @Max(24)
  limit?: number;
}
