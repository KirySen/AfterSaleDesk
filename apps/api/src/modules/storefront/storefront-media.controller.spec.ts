import { ConfigService } from '@nestjs/config';
import { NotFoundException } from '@nestjs/common';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StorefrontMediaController } from './storefront-media.controller';

describe('StorefrontMediaController', () => {
  let directory: string;
  let controller: StorefrontMediaController;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'storefront-media-'));
    controller = new StorefrontMediaController({
      get: () => directory,
    } as unknown as ConfigService);
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('streams a local content-hashed image with the right media type', async () => {
    const filename = `${'a'.repeat(64)}.jpg`;
    const contents = Buffer.from('fake-jpeg-data');
    await writeFile(join(directory, filename), contents);

    const image = await controller.getImage(filename);

    expect(image.getHeaders()).toMatchObject({
      type: 'image/jpeg',
      length: contents.length,
    });
    const streamed: Buffer[] = [];
    for await (const chunk of image.getStream()) {
      streamed.push(Buffer.from(chunk));
    }
    expect(Buffer.concat(streamed)).toEqual(contents);
  });

  it('rejects path traversal and unknown file names', async () => {
    await expect(
      controller.getImage(`../${'a'.repeat(64)}.jpg`),
    ).rejects.toThrow(NotFoundException);
  });

  it('returns not found for a valid hash with no local image', async () => {
    await expect(
      controller.getImage(`${'b'.repeat(64)}.webp`),
    ).rejects.toThrow(NotFoundException);
  });
});
