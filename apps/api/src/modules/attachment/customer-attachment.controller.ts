import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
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
  @ApiOperation({ summary: '上传消费者本人售后工单图片或 PDF 附件（最大 5 MB）' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @UseInterceptors(FileInterceptor('file', getImageUploadOptions()))
  upload(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('ticketId') ticketId: string,
    @UploadedFile() file: UploadedImage,
  ) {
    return this.attachments.addForCustomer(customer, ticketId, file);
  }

  @Get(':ticketId/attachments/:attachmentId')
  @ApiOperation({ summary: '下载本人可见的公开附件' })
  @ApiOkResponse({ description: '返回图片流' })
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

  @Delete(':ticketId/attachments/:attachmentId')
  @ApiOperation({ summary: '删除消费者本人上传的公开附件' })
  @ApiOkResponse({ description: '附件记录和存储文件已删除' })
  remove(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('ticketId') ticketId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.attachments.deleteForCustomer(
      customer,
      ticketId,
      attachmentId,
    );
  }
}
