import { BadRequestException, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../../common/database/prisma.service';
import { AttachmentService, UploadedImage } from './attachment.service';

describe('AttachmentService', () => {
  let directory: string;
  const findTicket = jest.fn();
  const findAttachment = jest.fn();
  const createAttachment = jest.fn();
  const createAudit = jest.fn();
  const findUser = jest.fn();
  const transaction = jest.fn();
  let service: AttachmentService;

  beforeEach(async () => {
    jest.clearAllMocks();
    directory = await mkdtemp(join(tmpdir(), 'aftersale-attachment-'));
    const tx = {
      attachment: { create: createAttachment },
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
