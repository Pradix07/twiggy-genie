import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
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
export type EvalDietInput = (typeof ALLOWED_DIETS)[number];

export class CreateEvalTokenDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsIn(ALLOWED_DIETS)
  diet?: EvalDietInput;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value)
      ? value.map((item) => (typeof item === 'string' ? item.trim().toLowerCase() : item))
      : value,
  )
  allergens?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  /** Optional budget in integer INR rupees (converted to integer paise server-side). */
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(100_000)
  budget?: number;

  /** Optional budget in integer paise (takes precedence over `budget` when supplied). */
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(10_000_000)
  budgetPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(5)
  maxSpiceLevel?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  displayName?: string;
}
