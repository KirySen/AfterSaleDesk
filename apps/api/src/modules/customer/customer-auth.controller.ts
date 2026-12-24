import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CustomerAuthService } from './customer-auth.service';
import { CustomerLoginDto } from './dto/customer-login.dto';
import { CurrentCustomer } from './decorators/current-customer.decorator';
import { AuthenticatedCustomer } from './customer.types';
import { CustomerAuthGuard } from './guards/customer-auth.guard';
import { RefreshTokenDto } from '../auth/dto/refresh-token.dto';

@Controller('customer/auth')
@ApiTags('Customer Authentication')
export class CustomerAuthController {
  constructor(private readonly authService: CustomerAuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '消费者使用手机号和密码登录，由服务端匹配所属商户' })
  @ApiOkResponse({ description: '返回独立的消费者 JWT 和刷新令牌' })
  login(@Body() input: CustomerLoginDto) {
    return this.authService.login(input);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '轮换消费者 Refresh Token' })
  refresh(@Body() input: RefreshTokenDto) {
    return this.authService.refresh(input.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '撤销消费者 Refresh Token' })
  logout(@Body() input: RefreshTokenDto) {
    return this.authService.logout(input.refreshToken);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: '读取当前消费者资料' })
  @UseGuards(CustomerAuthGuard)
  me(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
    };
  }
}
