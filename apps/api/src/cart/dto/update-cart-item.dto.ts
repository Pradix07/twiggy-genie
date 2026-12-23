import { IsInt, Max, Min } from 'class-validator';
import { MAX_CART_ITEM_QUANTITY } from './add-cart-item.dto';

export class UpdateCartItemDto {
  @IsInt()
  @Min(1)
  @Max(MAX_CART_ITEM_QUANTITY)
  quantity!: number;
}
