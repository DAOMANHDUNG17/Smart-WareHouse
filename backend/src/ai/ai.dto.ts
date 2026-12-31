import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const supplied = (_: unknown, value: unknown) => value !== undefined;
export const alertStatuses = ['NEW', 'CONFIRMED', 'FALSE_ALARM', 'COUNT'] as const;
export type AlertStatus = typeof alertStatuses[number];

export class AlertIdDto {
  @ApiProperty({ type: String }) @IsString() @Matches(/^[1-9][0-9]{0,17}$/)
  id!: string;
}
export class ReviewAlertDto {
  @ApiProperty({ enum: alertStatuses }) @IsIn(alertStatuses)
  status!: AlertStatus;
}
export class RestockQueryDto {
  @ApiPropertyOptional({ default: true, description: 'Loại giao dịch đang bị cảnh báo khỏi dự báo' })
  @Transform(({ value }: { value: unknown }) => value === 'true' ? true : value === 'false' ? false : value) @IsBoolean()
  exclude_suspects = true;
}
export class RestockProductDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(20)
  productId!: string;
}
export class PatchRestockDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 60 }) @ValidateIf(supplied) @IsInt() @Min(1) @Max(60)
  lead_days?: number;
  @ApiPropertyOptional({ description: 'true: áp dụng mức AI đề xuất đang lưu; false: bỏ' }) @ValidateIf(supplied) @IsBoolean()
  apply_advice?: boolean;
  @ApiPropertyOptional({ description: 'Duyệt gợi ý với số lượng do máy chủ tính' }) @ValidateIf(supplied) @IsIn([true])
  approve?: true;
}
