import { BadRequestException } from '@nestjs/common';
import { diskStorage } from 'multer';
import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { extname, resolve } from 'node:path';

export function normalizeOriginalFilename(name: string): string {
  let normalized = name;
  const hasNonLatinCharacter = [...name].some(
    (character) => (character.codePointAt(0) ?? 0) > 0xff,
  );
  const hasLatin1HighBytes = /[\u0080-\u00ff]/.test(name);
  if (!hasNonLatinCharacter && hasLatin1HighBytes) {
    const decoded = Buffer.from(name, 'latin1').toString('utf8');
    if (!decoded.includes('\uFFFD')) {
      normalized = decoded;
    }
  }
  normalized = normalized.replace(/[\\/\0\r\n\t]/g, '').trim();
  if (!normalized) normalized = 'attachment';
  if (normalized.length > 255) {
    const extension = extname(normalized).slice(0, 12);
    normalized = `${normalized.slice(0, 255 - extension.length)}${extension}`;
  }
  return normalized;
}

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export function getImageUploadOptions(options: {
  maxFiles?: number;
  imageOnly?: boolean;
} = {}) {
  const maxFiles = options.maxFiles ?? 1;
  const allowedTypes = options.imageOnly
    ? new Set(['image/jpeg', 'image/png', 'image/webp'])
    : ALLOWED_IMAGE_TYPES;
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
              : file.mimetype === 'application/pdf'
                ? '.pdf'
                : '.webp';
        callback(null, `${randomUUID()}${extension}`);
      },
    }),
    limits: { fileSize: MAX_IMAGE_BYTES, files: maxFiles },
    fileFilter: (
      _request: unknown,
      file: Express.Multer.File,
      callback: (error: Error | null, acceptFile: boolean) => void,
    ) => {
      if (!allowedTypes.has(file.mimetype)) {
        callback(
          new BadRequestException(
            'Only JPEG, PNG, WebP images and PDF files are allowed',
          ),
          false,
        );
        return;
      }
      const normalizedName = normalizeOriginalFilename(file.originalname);
      if (extname(normalizedName).length > 12) {
        callback(new BadRequestException('Invalid image filename'), false);
        return;
      }
      file.originalname = normalizedName;
      callback(null, true);
    },
  };
}
