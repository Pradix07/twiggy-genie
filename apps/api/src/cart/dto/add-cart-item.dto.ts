import { IsInt, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export const MAX_CART_ITEM_QUANTITY = 50;

export class AddCartItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  dishId!: string;

  @IsInt()
  @Min(1)
  @Max(MAX_CART_ITEM_QUANTITY)
  quantity!: number;
}
