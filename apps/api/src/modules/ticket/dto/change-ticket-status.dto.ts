import { Type } from 'class-transformer';
import { IsEnum, IsInt, Min } from 'class-validator';
import { TicketStatus } from '@prisma/client';

export class ChangeTicketStatusDto {
  @IsEnum(TicketStatus)
  status!: TicketStatus;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;
}
