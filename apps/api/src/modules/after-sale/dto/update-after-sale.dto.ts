import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { AfterSaleStatus } from '@prisma/client';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateAfterSaleDto {
  @ApiPropertyOptional({ enum: AfterSaleStatus })
  @IsOptional()
  @IsEnum(AfterSaleStatus)
  status?: AfterSaleStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  assigneeId?: string;

  @ApiPropertyOptional({ description: 'ERP 外部处理单号；空字符串清除' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  externalRef?: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  @ApiPropertyOptional({
    description: '备注是否仅员工可见，默认 true',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  isInternal?: boolean;
}
