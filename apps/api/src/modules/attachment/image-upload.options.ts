import { BadRequestException } from '@nestjs/common';
import { diskStorage } from 'multer';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { extname, resolve } from 'node:path';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export function getImageUploadOptions() {
  const uploadDirectory = resolve(
    process.cwd(),
    process.env.UPLOAD_DIR ?? 'uploads',
  );
  mkdirSync(uploadDirectory, { recursive: true });

  return {
    storage: diskStorage({
      destination: uploadDirectory,
      filename: (_request, file, callback) => {
        const extension =
          file.mimetype === 'image/jpeg'
            ? '.jpg'
            : file.mimetype === 'image/png'
              ? '.png'
              : '.webp';
        callback(null, `${randomUUID()}${extension}`);
      },
    }),
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    fileFilter: (
      _request: unknown,
      file: Express.Multer.File,
      callback: (error: Error | null, acceptFile: boolean) => void,
    ) => {
      if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
        callback(
          new BadRequestException('Only JPEG, PNG and WebP images are allowed'),
          false,
        );
        return;
      }
      if (extname(file.originalname).length > 12) {
        callback(new BadRequestException('Invalid image filename'), false);
        return;
      }
      callback(null, true);
    },
  };
}
