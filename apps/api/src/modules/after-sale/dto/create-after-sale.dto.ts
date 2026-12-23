import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { AfterSaleType } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateAfterSaleDto {
  @ApiProperty({ enum: AfterSaleType })
  @IsEnum(AfterSaleType)
  type!: AfterSaleType;

  @ApiProperty({ description: '售后原因/客户诉求', maxLength: 2000 })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  reason!: string;

  @ApiPropertyOptional({ description: '关联订单 ID，必须属于工单客户' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  orderId?: string;

  @ApiPropertyOptional({ description: '负责员工 ID' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  assigneeId?: string;
}
