import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class SetTicketOrderDto {
  @ApiPropertyOptional({
    description: '要关联的订单 ID；传 null 解除关联',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  orderId?: string | null;
}
