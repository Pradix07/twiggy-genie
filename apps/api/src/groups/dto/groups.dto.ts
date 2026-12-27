import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateGroupDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  restaurantId!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(48)
  expiresInHours?: number;
}

export class JoinGroupDto {
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  joinCode!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  dietaryNote?: string;
}

export class AddGroupItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  dishId!: string;

  @IsInt()
  @Min(1)
  @Max(20)
  quantity!: number;
}

export class UpdateGroupItemDto {
  @IsInt()
  @Min(1)
  @Max(20)
  quantity!: number;
}

export class PreviewGroupOrderDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  addressId!: string;
}

export class PlaceGroupOrderDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  confirmationId!: string;

  @IsString()
  @MinLength(16)
  @MaxLength(256)
  previewToken!: string;

  @IsString()
  @MinLength(16)
  @MaxLength(256)
  approvalToken!: string;
}
