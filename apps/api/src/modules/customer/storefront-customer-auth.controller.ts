import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { CustomerAuthService } from './customer-auth.service';
import {
  CustomerEmailCodeDto,
  CustomerRegisterDto,
} from './dto/customer-registration.dto';

function clientIp(request: Request): string {
  return (
    request.ip ||
    request.socket?.remoteAddress ||
    request.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
    'unknown'
  );
}

@Controller('storefront/:tenantRef/customer/auth')
@ApiTags('Customer Authentication')
export class StorefrontCustomerAuthController {
  constructor(private readonly authService: CustomerAuthService) {}

  @Post('email-code')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '向注册邮箱发送验证码；商户由当前品牌商城上下文确定',
  })
  @ApiOkResponse({ description: '验证码已发送，不返回验证码内容' })
  sendEmailCode(
    @Param('tenantRef') tenantRef: string,
    @Body() input: CustomerEmailCodeDto,
    @Req() request: Request,
  ) {
    return this.authService.sendRegistrationCode(
      tenantRef,
      input,
      clientIp(request),
    );
  }

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: '校验邮箱验证码并原子创建消费者账户' })
  @ApiCreatedResponse({
    description: '注册成功并返回消费者会话，不包含商户 ID',
  })
  register(
    @Param('tenantRef') tenantRef: string,
    @Body() input: CustomerRegisterDto,
    @Req() request: Request,
  ) {
    return this.authService.register(tenantRef, input, clientIp(request));
  }
}
