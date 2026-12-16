import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class RefreshTokenDto {
  @ApiProperty({ description: '单次使用的刷新令牌', writeOnly: true })
  @IsString()
  @MinLength(32)
  refreshToken!: string;
}
