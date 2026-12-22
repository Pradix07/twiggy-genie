import { DietPreference } from '@prisma/client';
import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  displayName?: string;

  @IsOptional()
  @ValidateIf((_obj, val) => val !== null)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  preferredCity?: string | null;

  @IsOptional()
  @IsEnum(DietPreference)
  dietPreference?: DietPreference;

  @IsOptional()
  @ValidateIf((_obj, val) => val !== null)
  @IsInt()
  @Min(0)
  @Max(5)
  maxSpiceLevel?: number | null;

  @IsOptional()
  @ValidateIf((_obj, val) => val !== null)
  @IsInt()
  @Min(1)
  defaultBudgetPaise?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(64, { each: true })
  excludedAllergens?: string[];
}
