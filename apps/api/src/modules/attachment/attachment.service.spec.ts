import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../../common/database/prisma.service';
import { AttachmentService, UploadedImage } from './attachment.service';

describe('AttachmentService', () => {
  let directory: string;
  const findTicket = jest.fn();
  const findAttachment = jest.fn();
  const createAttachment = jest.fn();
  const deleteAttachment = jest.fn();
  const createAudit = jest.fn();
  const findUser = jest.fn();
  const transaction = jest.fn();
  let service: AttachmentService;

  beforeEach(async () => {
    jest.clearAllMocks();
    directory = await mkdtemp(join(tmpdir(), 'aftersale-attachment-'));
    const tx = {
      attachment: { create: createAttachment, deleteMany: deleteAttachment },
      auditLog: { create: createAudit },
      user: { findFirst: findUser },
    };
    transaction.mockImplementation(
      (callback: (client: typeof tx) => unknown) => callback(tx),
    );
    service = new AttachmentService({
      ticket: { findFirst: findTicket },
      attachment: { findFirst: findAttachment },
      $transaction: transaction,
    } as unknown as PrismaService);
  });

  afterEach(async () => {
    delete process.env.UPLOAD_DIR;
    await rm(directory, { recursive: true, force: true });
  });

  async function createImage(
    content = Buffer.from([0xff, 0xd8, 0xff, 0x00]),
    filename = 'upload.jpg',
  ): Promise<UploadedImage> {
    const path = join(directory, filename);
    await writeFile(path, content);
    return {
      filename,
      originalname: '../../customer-photo.jpg',
      mimetype: 'image/jpeg',
      size: content.length,
      path,
    };
  }

  it('stores a valid customer image and an audit record transactionally', async () => {
    const file = await createImage();
    findTicket.mockResolvedValue({
      id: 'ticket-1',
      status: 'OPEN',
    });
    createAttachment.mockResolvedValue({
      id: 'attachment-1',
      ticketId: 'ticket-1',
      originalName: 'customer-photo.jpg',
      mimeType: 'image/jpeg',
      size: file.size,
    });
    createAudit.mockResolvedValue({});

    await expect(
      service.addForCustomer(
        {
          id: 'customer-1',
          tenantId: 'tenant-1',
          name: 'Customer',
          phone: '+15555550100',
        },
        'ticket-1',
        file,
      ),
    ).resolves.toMatchObject({
      id: 'attachment-1',
      originalName: 'customer-photo.jpg',
    });
    expect(findTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'ticket-1',
          tenantId: 'tenant-1',
          customerId: 'customer-1',
        },
      }),
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(createAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          actorType: 'CUSTOMER',
          actorId: 'customer-1',
          action: 'TICKET_ATTACHMENT_ADDED',
        }),
      }),
    );
  });

  it('accepts a PDF attachment and stores its original filename', async () => {
    const content = Buffer.from('%PDF-1.4 test pdf');
    const path = join(directory, 'document.pdf');
    await writeFile(path, content);
    findTicket.mockResolvedValue({ id: 'ticket-1', status: 'OPEN' });
    createAttachment.mockResolvedValue({
      id: 'attachment-pdf',
      ticketId: 'ticket-1',
      originalName: '售后说明.pdf',
      mimeType: 'application/pdf',
      size: content.length,
      uploaderType: 'CUSTOMER',
    });
    createAudit.mockResolvedValue({});

    await expect(
      service.addForCustomer(
        {
          id: 'customer-1',
          tenantId: 'tenant-1',
          name: 'Customer',
          phone: '+15555550100',
        },
        'ticket-1',
        {
          filename: 'document.pdf',
          originalname: '售后说明.pdf',
          mimetype: 'application/pdf',
          size: content.length,
          path,
        },
      ),
    ).resolves.toMatchObject({
      id: 'attachment-pdf',
      mimeType: 'application/pdf',
    });
    expect(createAttachment).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          originalName: '售后说明.pdf',
          mimeType: 'application/pdf',
        }),
      }),
    );
  });

  it('rejects spoofed image MIME types and removes the temporary file', async () => {
    const file = await createImage(Buffer.from('not a jpeg'));
    findTicket.mockResolvedValue({ id: 'ticket-1', status: 'OPEN' });

    await expect(
      service.addForCustomer(
        {
          id: 'customer-1',
          tenantId: 'tenant-1',
          name: 'Customer',
          phone: '+15555550100',
        },
        'ticket-1',
        file,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('does not disclose attachments belonging to another customer', async () => {
    findAttachment.mockResolvedValue(null);

    await expect(
      service.openForCustomer(
        {
          id: 'customer-2',
          tenantId: 'tenant-1',
          name: 'Other Customer',
          phone: '+15555550101',
        },
        'ticket-1',
        'attachment-1',
      ),
    ).rejects.toThrow(NotFoundException);
    expect(findAttachment).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'attachment-1',
          ticketId: 'ticket-1',
          tenantId: 'tenant-1',
          isInternal: false,
          ticket: { customerId: 'customer-2' },
        },
      }),
    );
  });

  it('deletes an authorized employee attachment, file and audit record', async () => {
    process.env.UPLOAD_DIR = directory;
    const imagePath = join(directory, 'stored.png');
    await writeFile(imagePath, Buffer.from('stored image'));
    findAttachment.mockResolvedValue({
      id: 'attachment-1',
      storageKey: 'stored.png',
      originalName: '售后凭证.png',
      isInternal: false,
      ticket: { status: 'IN_PROGRESS' },
    });
    deleteAttachment.mockResolvedValue({ count: 1 });
    findUser.mockResolvedValue({ role: UserRole.AGENT });
    createAudit.mockResolvedValue({});

    await expect(
      service.deleteForEmployee(
        { id: 'agent-1', tenantId: 'tenant-1', role: UserRole.AGENT },
        'ticket-1',
        'attachment-1',
      ),
    ).resolves.toEqual({ success: true });
    expect(deleteAttachment).toHaveBeenCalledWith({
      where: {
        id: 'attachment-1',
        ticketId: 'ticket-1',
        tenantId: 'tenant-1',
      },
    });
    expect(createAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'TICKET_ATTACHMENT_DELETED',
          entityId: 'ticket-1',
        }),
      }),
    );
    await expect(readFile(imagePath)).rejects.toThrow();
  });

  it('does not delete attachments on closed tickets', async () => {
    findAttachment.mockResolvedValue({
      id: 'attachment-1',
      storageKey: 'stored.png',
      originalName: '售后凭证.png',
      isInternal: false,
      ticket: { status: 'CLOSED' },
    });

    await expect(
      service.deleteForEmployee(
        { id: 'admin-1', tenantId: 'tenant-1', role: UserRole.ADMIN },
        'ticket-1',
        'attachment-1',
      ),
    ).rejects.toThrow(ConflictException);
    expect(deleteAttachment).not.toHaveBeenCalled();
  });

  it('does not let a customer delete a staff attachment', async () => {
    findTicket.mockResolvedValue({ id: 'ticket-1', status: 'OPEN' });
    findAttachment.mockResolvedValue(null);

    await expect(
      service.deleteForCustomer(
        {
          id: 'customer-1',
          tenantId: 'tenant-1',
          name: 'Customer',
          phone: '+15555550100',
        },
        'ticket-1',
        'staff-attachment',
      ),
    ).rejects.toThrow(NotFoundException);
    expect(findAttachment).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          uploaderType: 'CUSTOMER',
          uploaderId: 'customer-1',
          isInternal: false,
        }),
      }),
    );
    expect(deleteAttachment).not.toHaveBeenCalled();
  });

  it('returns an uploaded image as a stream only for an authorized ticket', async () => {
    process.env.UPLOAD_DIR = directory;
    const imagePath = join(directory, 'stored.png');
    await mkdir(directory, { recursive: true });
    await writeFile(imagePath, Buffer.from('safe test image'));
    findAttachment.mockResolvedValue({
      id: 'attachment-1',
      tenantId: 'tenant-1',
      ticketId: 'ticket-1',
      storageKey: 'stored.png',
      mimeType: 'image/png',
    });

    const result = await service.openForEmployee(
      {
        id: 'admin-1',
        tenantId: 'tenant-1',
        role: UserRole.ADMIN,
      },
      'ticket-1',
      'attachment-1',
    );

    expect(result.mimeType).toBe('image/png');
    expect(findAttachment).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'attachment-1',
          ticketId: 'ticket-1',
          tenantId: 'tenant-1',
        },
      }),
    );
    result.stream.destroy();
  });
});
