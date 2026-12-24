import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CustomerEmailCodeDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @ApiProperty({ description: '接收验证码的注册邮箱', example: 'member@example.com' })
  @IsString()
  @IsEmail({}, { message: '邮箱格式不正确' })
  @MaxLength(254)
  email!: string;
}

export class CustomerRegisterDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @ApiProperty({ description: '注册邮箱（须先完成验证码验证）' })
  @IsString()
  @IsEmail({}, { message: '邮箱格式不正确' })
  @MaxLength(254)
  email!: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ApiProperty({ description: '6 位邮箱验证码', example: '123456' })
  @IsString()
  @Matches(/^\d{6}$/, { message: '请输入 6 位数字验证码' })
  code!: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ApiProperty({ description: '用于手机号 + 密码登录的手机号', example: '+15555550100' })
  @IsString()
  @Matches(/^\+?[0-9]{7,15}$/, { message: '手机号格式不正确' })
  phone!: string;

  @ApiProperty({
    description: '登录密码（8-72 位，需同时包含字母和数字）',
    format: 'password',
    writeOnly: true,
  })
  @IsString()
  @MinLength(8, { message: '密码至少需要 8 位' })
  @MaxLength(72, { message: '密码不能超过 72 位' })
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).{8,72}$/, {
    message: '密码需为 8-72 位且同时包含字母和数字',
  })
  password!: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ApiPropertyOptional({ description: '显示名称；留空则使用邮箱前缀', maxLength: 60 })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;
}
