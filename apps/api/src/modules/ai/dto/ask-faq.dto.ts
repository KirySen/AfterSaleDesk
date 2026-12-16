import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class AskFaqDto {
  @ApiProperty({ description: '售后政策相关问题', maxLength: 1000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  question!: string;
}
