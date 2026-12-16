import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Body,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  StreamableFile,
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
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/auth.types';
import { getImageUploadOptions } from './image-upload.options';
import { AttachmentService, UploadedImage } from './attachment.service';
import { EmployeeAttachmentDto } from './dto/employee-attachment.dto';

@ApiTags('Employee Attachments')
@ApiBearerAuth()
@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class EmployeeAttachmentController {
  constructor(private readonly attachments: AttachmentService) {}

  @Post('tickets/:ticketId/attachments')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: '上传 JPEG、PNG、WebP 图片或 PDF 附件（最大 5 MB）' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        isInternal: { type: 'boolean', default: false },
      },
      required: ['file'],
    },
  })
  @UseInterceptors(FileInterceptor('file', getImageUploadOptions()))
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @Param('ticketId') ticketId: string,
    @UploadedFile() file: UploadedImage,
    @Body() input: EmployeeAttachmentDto,
  ) {
    return this.attachments.addForEmployee(
      user,
      ticketId,
      file,
      input.isInternal,
    );
  }

  @Get('tickets/:ticketId/attachments/:attachmentId')
  @ApiOperation({ summary: '下载员工授权范围内的工单附件' })
  @ApiOkResponse({ description: '返回图片流' })
  async download(
    @CurrentUser() user: AuthenticatedUser,
    @Param('ticketId') ticketId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    const file = await this.attachments.openForEmployee(
      user,
      ticketId,
      attachmentId,
    );
    return new StreamableFile(file.stream, { type: file.mimeType });
  }

  @Delete('tickets/:ticketId/attachments/:attachmentId')
  @ApiOperation({ summary: '删除员工授权范围内的工单附件并记录审计' })
  @ApiOkResponse({ description: '附件记录和存储文件已删除' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('ticketId') ticketId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.attachments.deleteForEmployee(
      user,
      ticketId,
      attachmentId,
    );
  }
}
