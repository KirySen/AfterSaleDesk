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
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateErpConnectionDto {
  @ApiProperty({ description: '连接显示名称', maxLength: 80 })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @ApiProperty({ enum: ErpProvider, description: 'ERP 适配器类型' })
  @IsEnum(ErpProvider)
  provider!: ErpProvider;

  @ApiPropertyOptional({
    description: 'HTTP 适配器的 ERP 基础地址；MOCK 不需要',
    maxLength: 255,
  })
  @IsOptional()
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  @MaxLength(255)
  baseUrl?: string;

  @ApiPropertyOptional({ description: 'ERP API 凭证，会加密保存且不会返回' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  apiKey?: string;

  @ApiPropertyOptional({
    description: '适配器配置，例如 MOCK 的 samplePrefix/customerPhone',
  })
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}
