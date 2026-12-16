import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateTicketMessageDto {
  @ApiProperty({ description: '员工回复或内部备注内容', maxLength: 5000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  content!: string;

  @ApiPropertyOptional({
    description: 'true 时仅员工可见；消费者接口不会返回该消息',
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  isInternal = false;
}
