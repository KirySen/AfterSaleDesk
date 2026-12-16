import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AttachmentUploaderType,
  UserRole,
} from '@prisma/client';
import { createReadStream, promises as fs } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaService } from '../../common/database/prisma.service';
import { AuthenticatedCustomer } from '../customer/customer.types';
import { TicketActor } from '../ticket/ticket.service';
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  normalizeOriginalFilename,
} from './image-upload.options';

export interface UploadedImage {
  filename: string;
  originalname: string;
  mimetype: string;
  size: number;
  path: string;
}

@Injectable()
export class AttachmentService {
  constructor(private readonly prisma: PrismaService) {}

  async addForEmployee(
    actor: TicketActor,
    ticketId: string,
    file?: UploadedImage,
    isInternal = false,
  ) {
    if (!file) throw new BadRequestException('Image file is required');
    const ticket = await this.prisma.ticket.findFirst({
      where: {
        id: ticketId,
        tenantId: actor.tenantId,
        ...(actor.role === UserRole.AGENT
          ? { assigneeId: actor.id }
          : {}),
      },
      select: { id: true },
    });
    if (!ticket) {
      await this.removeFile(file.path);
      throw new NotFoundException('Ticket not found');
    }
    return this.persist(
      actor.tenantId,
      ticket.id,
      actor.id,
      'USER',
      file,
      isInternal,
    );
  }

  async addForCustomer(
    customer: AuthenticatedCustomer,
    ticketId: string,
    file?: UploadedImage,
  ) {
    if (!file) throw new BadRequestException('Image file is required');
    const ticket = await this.prisma.ticket.findFirst({
      where: {
        id: ticketId,
        tenantId: customer.tenantId,
        customerId: customer.id,
      },
      select: { id: true, status: true },
    });
    if (!ticket || ticket.status === 'CLOSED') {
      await this.removeFile(file.path);
      throw new NotFoundException('Ticket not found');
    }
    return this.persist(
      customer.tenantId,
      ticket.id,
      customer.id,
      'CUSTOMER',
      file,
      false,
    );
  }

  async openForEmployee(
    actor: TicketActor,
    ticketId: string,
    attachmentId: string,
  ) {
    const attachment = await this.prisma.attachment.findFirst({
      where: {
        id: attachmentId,
        ticketId,
        tenantId: actor.tenantId,
        ...(actor.role === UserRole.AGENT
          ? { ticket: { assigneeId: actor.id } }
          : {}),
      },
    });
    if (!attachment) throw new NotFoundException('Attachment not found');
    return {
      stream: await this.openStoredFile(attachment.storageKey),
      mimeType: attachment.mimeType,
    };
  }

  async openForCustomer(
    customer: AuthenticatedCustomer,
    ticketId: string,
    attachmentId: string,
  ) {
    const attachment = await this.prisma.attachment.findFirst({
      where: {
        id: attachmentId,
        ticketId,
        tenantId: customer.tenantId,
        isInternal: false,
        ticket: { customerId: customer.id },
      },
    });
    if (!attachment) throw new NotFoundException('Attachment not found');
    return {
      stream: await this.openStoredFile(attachment.storageKey),
      mimeType: attachment.mimeType,
    };
  }

  private async persist(
    tenantId: string,
    ticketId: string,
    uploaderId: string,
    uploaderType: AttachmentUploaderType,
    file: UploadedImage,
    isInternal: boolean,
  ) {
    try {
      await this.validateImageFile(file);
      const originalName = normalizeOriginalFilename(file.originalname);
      const attachment = await this.prisma.$transaction(async (tx) => {
        const created = await tx.attachment.create({
          data: {
            tenantId,
            ticketId,
            storageKey: file.filename,
            originalName,
            mimeType: file.mimetype,
            size: file.size,
            isInternal,
            uploaderType,
            uploaderId,
          },
          select: {
            id: true,
            ticketId: true,
            originalName: true,
            mimeType: true,
            size: true,
            isInternal: true,
            createdAt: true,
          },
        });
        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: uploaderId,
            actorType:
              uploaderType === AttachmentUploaderType.USER ? 'USER' : 'CUSTOMER',
            actorRole:
              uploaderType === AttachmentUploaderType.USER
                ? (await tx.user.findFirst({
                    where: { id: uploaderId, tenantId },
                    select: { role: true },
                  }))?.role
                : null,
            action: 'TICKET_ATTACHMENT_ADDED',
            entityType: 'TICKET',
            entityId: ticketId,
            metadata: {
              attachmentId: created.id,
              mimeType: created.mimeType,
              size: created.size,
              isInternal: created.isInternal,
            },
          },
        });
        return created;
      });
      return attachment;
    } catch (error) {
      await this.removeFile(file.path);
      throw error;
    }
  }

  private async validateImageFile(file: UploadedImage) {
    if (
      !ALLOWED_IMAGE_TYPES.has(file.mimetype) ||
      file.size <= 0 ||
      file.size > MAX_IMAGE_BYTES
    ) {
      throw new BadRequestException('Invalid image type or size');
    }

    const buffer = await fs.readFile(file.path);
    const signatureMatches =
      (file.mimetype === 'image/jpeg' &&
        buffer.length >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff) ||
      (file.mimetype === 'image/png' &&
        buffer.subarray(0, 8).equals(
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        )) ||
      (file.mimetype === 'image/webp' &&
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP');
    if (!signatureMatches) {
      throw new BadRequestException('Image content does not match its MIME type');
    }
  }

  private async openStoredFile(storageKey: string) {
    const root = resolve(process.cwd(), process.env.UPLOAD_DIR ?? 'uploads');
    const path = resolve(root, storageKey);
    if (!path.startsWith(`${root}/`)) {
      throw new NotFoundException('Attachment not found');
    }
    try {
      await fs.access(path);
    } catch {
      throw new NotFoundException('Attachment file is missing');
    }
    return createReadStream(path);
  }

  private async removeFile(path: string) {
    try {
      await fs.unlink(path);
    } catch {
      // The upload may have been rejected before Multer created it.
    }
  }
}
