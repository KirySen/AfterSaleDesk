import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateCustomerTicketDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty({ description: '售后申请主题', maxLength: 120, example: '商品无法开机' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  subject!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty({ description: '问题详情和首条公开消息', maxLength: 5000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  description!: string;

  @ApiPropertyOptional({ description: '关联订单 ID，必须属于当前消费者' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  orderId?: string;
}
