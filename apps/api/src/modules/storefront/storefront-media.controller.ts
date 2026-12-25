import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  StreamableFile,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { createReadStream, promises as fs } from 'node:fs';
import { join } from 'node:path';
import { resolveStorefrontMediaDirectory } from './storefront-media-path';

const HASHED_IMAGE_NAME = /^[a-f0-9]{64}\.(?:jpg|png|webp|avif|gif)$/;
const IMAGE_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
};

@Controller('storefront-media')
@ApiTags('Storefront Media')
export class StorefrontMediaController {
  constructor(private readonly config: ConfigService) {}

  @Get(':filename')
  @Header('Cache-Control', 'public, max-age=31536000, immutable')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ summary: '读取内容哈希命名的商城商品图片' })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif')
  async getImage(
    @Param('filename') filename: string,
  ): Promise<StreamableFile> {
    if (!HASHED_IMAGE_NAME.test(filename)) {
      throw new NotFoundException('Image not found');
    }

    const imagePath = join(
      resolveStorefrontMediaDirectory(
        this.config.get<string>('STOREFRONT_MEDIA_DIR'),
      ),
      filename,
    );
    let file: Awaited<ReturnType<typeof fs.stat>>;
    try {
      file = await fs.stat(imagePath);
    } catch {
      throw new NotFoundException('Image not found');
    }
    if (!file.isFile()) throw new NotFoundException('Image not found');

    const extension = filename.slice(filename.lastIndexOf('.')).toLowerCase();
    return new StreamableFile(createReadStream(imagePath), {
      type: IMAGE_TYPES[extension],
      length: file.size,
    });
  }
}
