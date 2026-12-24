import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateStorefrontSettingsDto {
  @ApiPropertyOptional({ description: '自有品牌名称', maxLength: 60 })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  brandName?: string;

  @ApiPropertyOptional({ description: '品牌标记（1-2 个字符）', maxLength: 4 })
  @IsOptional()
  @IsString()
  @MaxLength(4)
  brandMark?: string;

  @ApiPropertyOptional({ maxLength: 160 })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  tagline?: string;

  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  heroBadge?: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  heroTitle?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  heroSubtitle?: string;

  @ApiPropertyOptional({ description: '合规展示提示', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  serviceNotice?: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  serviceHours?: string;

  @ApiPropertyOptional({ description: '商户是否申请开启线上交易（受合规与平台开关约束）' })
  @IsOptional()
  @IsBoolean()
  onlineSalesEnabled?: boolean;

  @ApiPropertyOptional({ description: '目标市场书面合规结论编号或存档引用', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  onlineSalesApprovalRef?: string;

  @ApiPropertyOptional({ description: '书面合规结论适用的目标市场', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  onlineSalesMarket?: string;

  @ApiPropertyOptional({ description: '统一运费（元）', minimum: 0 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999)
  shippingFee?: number;

  @ApiPropertyOptional({
    description: '满额包邮门槛（元）；留空或 null 表示不启用满额包邮',
    nullable: true,
    minimum: 0,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999)
  freeShippingThreshold?: number | null;

  @ApiPropertyOptional({ description: '配送与发货时效说明', maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  shippingNotice?: string;
}

