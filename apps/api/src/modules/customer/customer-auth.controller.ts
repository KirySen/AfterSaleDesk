import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentCustomer } from './decorators/current-customer.decorator';
import { CustomerAuthService } from './customer-auth.service';
import { CustomerLoginDto } from './dto/customer-login.dto';
import { AuthenticatedCustomer } from './customer.types';
import { CustomerAuthGuard } from './guards/customer-auth.guard';

@Controller('customer/auth')
@ApiTags('Customer Authentication')
export class CustomerAuthController {
  constructor(private readonly authService: CustomerAuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() input: CustomerLoginDto) {
    return this.authService.login(input);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(CustomerAuthGuard)
  me(@CurrentCustomer() customer: AuthenticatedCustomer) {
    return customer;
  }
}
