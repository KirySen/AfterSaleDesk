import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class AddCartItemDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty({ description: '上架商品 ID' })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  productId!: string;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 99 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity = 1;
}

export class UpdateCartItemDto {
  @ApiProperty({ minimum: 1, maximum: 99 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;
}

export class CreateStorefrontOrderDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty({ description: '收货人姓名', maxLength: 60 })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  shippingName!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty({ description: '收货人手机号' })
  @IsString()
  @Matches(/^\+?[0-9]{7,15}$/, { message: '收货手机号格式不正确' })
  shippingPhone!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty({ description: '详细收货地址', maxLength: 300 })
  @IsString()
  @MinLength(5, { message: '请填写完整的收货地址' })
  @MaxLength(300)
  shippingAddress!: string;
}

export class ConfirmPaymentDto {
  @ApiProperty({ enum: ['SUCCESS', 'FAIL'] })
  @IsIn(['SUCCESS', 'FAIL'])
  outcome!: 'SUCCESS' | 'FAIL';
}

export class ShipOrderDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty({ description: '物流公司', maxLength: 60 })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  carrier!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty({ description: '物流单号', maxLength: 80 })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  trackingNo!: string;
}


export class FavoriteProductDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty({ description: '商品 slug' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  slug!: string;
}
