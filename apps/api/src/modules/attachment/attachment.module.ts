import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AttachmentService } from './attachment.service';
import { EmployeeAttachmentController } from './employee-attachment.controller';

@Module({
  imports: [AuthModule],
  controllers: [EmployeeAttachmentController],
  providers: [AttachmentService],
  exports: [AttachmentService],
})
export class AttachmentModule {}
