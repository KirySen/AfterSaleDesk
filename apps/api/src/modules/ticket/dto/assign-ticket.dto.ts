import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Min } from 'class-validator';

export class AssignTicketDto {
  @ApiProperty({ description: '同租户内客服 User ID' })
  @IsString()
  assigneeId!: string;

  @ApiProperty({ description: '读取工单时的 version', minimum: 0 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;
}
