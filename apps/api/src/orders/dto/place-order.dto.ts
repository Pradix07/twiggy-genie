import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class PlaceOrderDto {
  @IsUUID()
  confirmationId!: string;

  @IsString()
  @MinLength(16)
  @MaxLength(128)
  approvalToken!: string;
}
