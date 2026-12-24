import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/auth.types';
import { getImageUploadOptions } from '../attachment/image-upload.options';
import { UploadedImage } from '../attachment/attachment.service';
import { ShipOrderDto } from './dto/commerce.dto';
import { StorefrontCommerceService } from './storefront-commerce.service';

@Controller('storefront-admin/orders')
@ApiTags('Storefront Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class StorefrontAdminOrderController {
  constructor(
    private readonly commerceService: StorefrontCommerceService,
  ) {}

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN, UserRole.AGENT)
  @ApiOperation({ summary: '客服确认线上订单，允许消费者付款' })
  @ApiOkResponse({ description: '返回已确认、待付款订单' })
  confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orderId: string,
  ) {
    return this.commerceService.confirmOrder(user, orderId);
  }

  @Post(':id/ship')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMIN, UserRole.AGENT)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: '为已支付的线上订单登记物流、上传发货照片并发货' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        carrier: { type: 'string' },
        trackingNo: { type: 'string' },
        photos: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
        },
      },
      required: ['carrier', 'trackingNo', 'photos'],
    },
  })
  @ApiOkResponse({ description: '返回已发货订单' })
  @UseInterceptors(
    FilesInterceptor(
      'photos',
      5,
      getImageUploadOptions({ maxFiles: 5, imageOnly: true }),
    ),
  )
  ship(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orderId: string,
    @Body() input: ShipOrderDto,
    @UploadedFiles() photos: UploadedImage[],
  ) {
    return this.commerceService.shipOrder(user, orderId, input, photos);
  }

  @Get(':id/shipping-photos/:photoKey')
  @Roles(UserRole.ADMIN, UserRole.AGENT)
  @ApiOperation({ summary: '读取订单发货照片' })
  @ApiOkResponse({ description: '返回订单发货图片' })
  async shippingPhoto(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orderId: string,
    @Param('photoKey') photoKey: string,
  ) {
    const photo = await this.commerceService.openShippingPhoto(
      user,
      orderId,
      photoKey,
    );
    return new StreamableFile(photo.stream, { type: photo.mimeType });
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '将已发货线上订单标记为已完成' })
  @ApiOkResponse({ description: '返回已完成订单' })
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orderId: string,
  ) {
    return this.commerceService.completeOrder(user, orderId);
  }

  @Post(':id/refund')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '通过支付网关为线上订单退款并更新状态' })
  @ApiOkResponse({ description: '返回已退款订单' })
  refund(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orderId: string,
  ) {
    return this.commerceService.refundOrder(user, orderId);
  }
}
