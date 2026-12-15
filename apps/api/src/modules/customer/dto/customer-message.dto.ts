import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CustomerMessageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  content!: string;
}
