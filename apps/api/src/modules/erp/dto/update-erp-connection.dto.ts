import {
  IsBoolean,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ErpProvider } from '@prisma/client';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateErpConnectionDto {
  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ enum: ErpProvider })
  @IsOptional()
  @IsEnum(ErpProvider)
  provider?: ErpProvider;

  @ApiPropertyOptional({ maxLength: 255 })
  @IsOptional()
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(255)
  baseUrl?: string;

  @ApiPropertyOptional({
    description: '传入新凭证会覆盖；传入空字符串会清除已有凭证',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  apiKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}
