import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class LogoutDto {
  @ApiProperty({ description: '需要撤销的刷新令牌', writeOnly: true })
  @IsString()
  @MinLength(32)
  refreshToken!: string;
}
