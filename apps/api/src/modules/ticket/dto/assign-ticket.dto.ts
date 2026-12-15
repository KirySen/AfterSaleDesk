import { Type } from 'class-transformer';
import { IsInt, IsString, Min } from 'class-validator';

export class AssignTicketDto {
  @IsString()
  assigneeId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;
}
