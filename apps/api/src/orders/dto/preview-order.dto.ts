import { IsUUID } from 'class-validator';

export class PreviewOrderDto {
  @IsUUID()
  addressId!: string;
}
