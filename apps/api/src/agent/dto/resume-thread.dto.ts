import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class ResumeThreadDto {
  @IsIn(['approved', 'rejected'])
  decision!: 'approved' | 'rejected';

  /**
   * Server-issued approval token obtained by the human browser from
   * `POST /orders/confirmations/:id/approve`. Never trusted as a boolean alone.
   */
  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(128)
  approvalToken?: string;

  /**
   * Supplemental acknowledgement flag for UX clarity. Server ALWAYS enforces
   * `OrderConfirmation.highValueApprovedAt` inside OrdersService.placeOrder.
   */
  @IsOptional()
  @IsBoolean()
  highValueAcknowledged?: boolean;

  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z0-9._:-]{1,128}$/)
  idempotencyKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
