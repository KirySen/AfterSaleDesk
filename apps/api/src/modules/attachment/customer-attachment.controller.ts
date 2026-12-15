import {
  Controller,
  Get,
  Param,
  Post,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { CurrentCustomer } from '../customer/decorators/current-customer.decorator';
import { AuthenticatedCustomer } from '../customer/customer.types';
import { CustomerAuthGuard } from '../customer/guards/customer-auth.guard';
import { AttachmentService, UploadedImage } from './attachment.service';
import { getImageUploadOptions } from './image-upload.options';

@ApiTags('Customer Attachments')
@ApiBearerAuth()
@Controller('customer/tickets')
@UseGuards(CustomerAuthGuard)
export class CustomerAttachmentController {
  constructor(private readonly attachments: AttachmentService) {}

  @Post(':ticketId/attachments')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', getImageUploadOptions()))
  upload(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('ticketId') ticketId: string,
    @UploadedFile() file: UploadedImage,
  ) {
    return this.attachments.addForCustomer(customer, ticketId, file);
  }

  @Get(':ticketId/attachments/:attachmentId')
  async download(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('ticketId') ticketId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    const file = await this.attachments.openForCustomer(
      customer,
      ticketId,
      attachmentId,
    );
    return new StreamableFile(file.stream, { type: file.mimeType });
  }
}
