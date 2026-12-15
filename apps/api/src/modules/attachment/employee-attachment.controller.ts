import {
  Controller,
  Get,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  StreamableFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/auth.types';
import { getImageUploadOptions } from './image-upload.options';
import { AttachmentService, UploadedImage } from './attachment.service';

@ApiTags('Employee Attachments')
@ApiBearerAuth()
@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class EmployeeAttachmentController {
  constructor(private readonly attachments: AttachmentService) {}

  @Post('tickets/:ticketId/attachments')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', getImageUploadOptions()))
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @Param('ticketId') ticketId: string,
    @UploadedFile() file: UploadedImage,
  ) {
    return this.attachments.addForEmployee(user, ticketId, file);
  }

  @Get('tickets/:ticketId/attachments/:attachmentId')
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
}
