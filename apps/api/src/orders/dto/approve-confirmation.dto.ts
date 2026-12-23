import { IsInt, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class ApproveConfirmationDto {
  @IsString()
  @MinLength(16)
  @MaxLength(128)
  previewToken!: string;

  @IsInt()
  @Min(1)
  expectedTotalPaise!: number;
}

export class ApproveHighValueConfirmationDto {
  @IsString()
  @MinLength(16)
  @MaxLength(128)
  approvalToken!: string;

  @IsInt()
  @Min(1)
  expectedTotalPaise!: number;
}
