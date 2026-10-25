import { BadRequestException } from '@nestjs/common';
import { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { diskStorage } from 'multer';

const ALLOWED_IMAGE_MIME_TYPES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
]);

const EXTENSION_BY_MIME_TYPE: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
};

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

export function createImageUploadOptions(
    subdirectory: string,
    maxFiles = 1,
): MulterOptions {
    const uploadPath = join(process.cwd(), 'uploads', subdirectory);

    return {
        storage: diskStorage({
            destination: (_request, _file, callback) => {
                if (!existsSync(uploadPath)) {
                    mkdirSync(uploadPath, { recursive: true });
                }

                callback(null, uploadPath);
            },
            filename: (_request, file, callback) => {
                const extension =
                    EXTENSION_BY_MIME_TYPE[file.mimetype] ??
                    extname(file.originalname).toLowerCase();

                callback(null, `${randomUUID()}${extension}`);
            },
        }),
        limits: {
            fileSize: MAX_IMAGE_SIZE_BYTES,
            files: maxFiles,
        },
        fileFilter: (_request, file, callback) => {
            if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype)) {
                callback(
                    new BadRequestException(
                        'Formato de imagen no permitido. Usa JPEG, PNG, WEBP o GIF.',
                    ),
                    false,
                );
                return;
            }

            callback(null, true);
        },
    };
}
