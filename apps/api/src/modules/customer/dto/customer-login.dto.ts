import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CustomerLoginDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty({ description: '租户 ID', example: 'cmxolkr3x0000uh8yg3ir7th4' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  tenantId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ApiProperty({ description: '消费者注册手机号', example: '+15555550100' })
  @ApiProperty({ description: '消费者密码', format: 'password', writeOnly: true })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  phone!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password!: string;
}
