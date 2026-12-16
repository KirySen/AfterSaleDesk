import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentCustomer } from '../customer/decorators/current-customer.decorator';
import { AuthenticatedCustomer } from '../customer/customer.types';
import { CustomerAuthGuard } from '../customer/guards/customer-auth.guard';
import { AiService } from './ai.service';
import { AskFaqDto } from './dto/ask-faq.dto';

@ApiTags('Customer AI')
@ApiBearerAuth()
@Controller('customer/ai')
@UseGuards(CustomerAuthGuard)
export class CustomerAiController {
  constructor(private readonly ai: AiService) {}

  @Post('faq')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '消费者基于本租户公开售后政策提问' })
  @ApiOkResponse({ description: '返回回答和引用；不能读取其他租户或内部备注' })
  askFaq(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Body() input: AskFaqDto,
  ) {
    return this.ai.answerFaq(customer.tenantId, input.question.trim());
  }
}
