import { ConfigService } from '@nestjs/config';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StorefrontAdminController } from './storefront-admin.controller';
import { StorefrontService } from './storefront.service';

describe('StorefrontAdminController product image upload', () => {
  let directory: string;
  let controller: StorefrontAdminController;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'storefront-admin-media-'));
    controller = new StorefrontAdminController(
      {} as StorefrontService,
      { get: () => directory } as unknown as ConfigService,
    );
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('stores a valid PNG under a content-hashed public media URL', async () => {
    const bytes = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('test-image'),
    ]);
    const result = await controller.uploadProductImage({
      buffer: bytes,
      size: bytes.length,
      mimetype: 'image/png',
    } as Express.Multer.File);

    expect(result).toMatchObject({
      url: expect.stringMatching(
        /^\/api\/v1\/storefront-media\/[a-f0-9]{64}\.png$/,
      ),
      contentType: 'image/png',
      size: bytes.length,
    });
    const savedImage = await readFile(join(directory, result.filename));
    expect(savedImage).toEqual(bytes);
  });

  it('rejects MIME types that are not supported or do not match the file bytes', async () => {
    await expect(
      controller.uploadProductImage({
        buffer: Buffer.from('not an image'),
        size: 12,
        mimetype: 'image/jpeg',
      } as Express.Multer.File),
    ).rejects.toThrow('图片内容与文件类型不匹配');
  });
});
