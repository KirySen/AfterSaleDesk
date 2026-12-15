import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

export class ClaimTicketDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;
}
