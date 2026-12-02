import sharp from 'sharp';
import type {
  ImageInput,
  ImageMetadata,
  ResizeOptions,
  ConvertOptions,
  ThumbnailOptions,
  GalleryProcessingOptions,
  ProcessedImage,
  GalleryResult,
  AvatarProcessingOptions,
  CoverProcessingOptions,
} from './types.js';
import type { ImageProcessingPort } from './image-processing.port.js';

const MIME_TO_FORMAT: Record<string, string> = {
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

const FORMAT_TO_MIME: Record<string, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  heif: 'image/avif',
};

function getSharpFormat(mimeType: string): keyof sharp.FormatEnum {
  return (MIME_TO_FORMAT[mimeType] ?? 'jpeg') as keyof sharp.FormatEnum;
}

function getMimeType(format: string): string {
  return FORMAT_TO_MIME[format] ?? 'image/jpeg';
}

function toSharpFit(fit?: ResizeOptions['fit']): keyof sharp.FitEnum | undefined {
  switch (fit) {
    case 'cover':
      return 'cover';
    case 'contain':
      return 'contain';
    case 'fill':
      return 'fill';
    case 'inside':
      return 'inside';
    case 'outside':
      return 'outside';
    default:
      return undefined;
  }
}

export class SharpAdapter implements ImageProcessingPort {
  async getMetadata(input: ImageInput): Promise<ImageMetadata> {
    const metadata = await sharp(input.buffer).metadata();
    return {
      width: metadata.width ?? 0,
      height: metadata.height ?? 0,
      format: metadata.format ?? 'unknown',
      hasAlpha: metadata.hasAlpha ?? false,
      exif: metadata.exif ? { ...metadata.exif as object } : undefined,
    };
  }

  async resize(input: ImageInput, options: ResizeOptions): Promise<ProcessedImage> {
    const { width, height, fit, withoutEnlargement } = options;
    const format = getSharpFormat(input.mimeType);

    const pipeline = sharp(input.buffer)
      .resize(width, height, {
        fit: toSharpFit(fit),
        withoutEnlargement: withoutEnlargement ?? false,
      });

    const outputFormat = format;
    const buffer = await pipeline.toFormat(outputFormat).toBuffer();
    const metadata = await sharp(buffer).metadata();
    const formatStr = String(metadata.format ?? outputFormat);

    return {
      buffer,
      mimeType: getMimeType(formatStr),
      width: metadata.width ?? 0,
      height: metadata.height ?? 0,
      format: formatStr,
    };
  }

  async convert(input: ImageInput, options: ConvertOptions): Promise<ProcessedImage> {
    const { format, quality = 80, lossless = false } = options;

    const pipeline = sharp(input.buffer);
    const buffer = await pipeline
      .toFormat(format, { quality, lossless })
      .toBuffer();

    const metadata = await sharp(buffer).metadata();
    const formatStr = String(metadata.format ?? format);

    return {
      buffer,
      mimeType: getMimeType(formatStr),
      width: metadata.width ?? 0,
      height: metadata.height ?? 0,
      format: formatStr === 'heif' && format === 'avif' ? 'avif' : formatStr,
    };
  }

  async generateThumbnail(input: ImageInput, options: ThumbnailOptions): Promise<ProcessedImage> {
    const { maxDimension, format = 'webp', quality = 80 } = options;

    const pipeline = sharp(input.buffer)
      .resize(maxDimension, maxDimension, {
        fit: 'inside',
        withoutEnlargement: true,
      });

    const buffer = await pipeline.toFormat(format, { quality }).toBuffer();
    const metadata = await sharp(buffer).metadata();
    const formatStr = String(metadata.format ?? format);

    return {
      buffer,
      mimeType: getMimeType(formatStr),
      width: metadata.width ?? 0,
      height: metadata.height ?? 0,
      format: formatStr,
    };
  }

  async processForGallery(input: ImageInput, options: GalleryProcessingOptions): Promise<GalleryResult> {
    const { thumbnail, variants } = options;

    const originalMetadata = await this.getMetadata(input);
    const originalFormat = getSharpFormat(input.mimeType);
    const originalBuffer = await sharp(input.buffer).toFormat(originalFormat).toBuffer();

    const original: ProcessedImage = {
      buffer: originalBuffer,
      mimeType: getMimeType(String(originalFormat)),
      width: originalMetadata.width,
      height: originalMetadata.height,
      format: String(originalFormat),
    };

    const thumbnailResult = await this.generateThumbnail(input, thumbnail);

    const variantResults: Record<string, ProcessedImage> = {};
    for (const variant of variants) {
      const { suffix, width, height, format = 'webp' } = variant;
      const resized = await this.resize(input, {
        width,
        height,
        fit: 'inside',
        withoutEnlargement: true,
      });
      const converted = await this.convert(
        { buffer: resized.buffer, mimeType: resized.mimeType },
        { format, quality: 80 }
      );
      variantResults[suffix] = converted;
    }

    return {
      original,
      thumbnail: thumbnailResult,
      variants: variantResults,
    };
  }

  async processForAvatar(input: ImageInput, options: AvatarProcessingOptions): Promise<ProcessedImage> {
    const { size, format = 'webp', quality = 80 } = options;

    const pipeline = sharp(input.buffer)
      .resize(size, size, {
        fit: 'cover',
        position: 'attention',
      });

    const buffer = await pipeline.toFormat(format, { quality }).toBuffer();
    const metadata = await sharp(buffer).metadata();
    const formatStr = String(metadata.format ?? format);

    return {
      buffer,
      mimeType: getMimeType(formatStr),
      width: metadata.width ?? 0,
      height: metadata.height ?? 0,
      format: formatStr,
    };
  }

  async processForCover(input: ImageInput, options: CoverProcessingOptions): Promise<ProcessedImage> {
    const { width, height, format = 'webp', quality = 80 } = options;

    const pipeline = sharp(input.buffer)
      .resize(width, height, {
        fit: 'cover',
        position: 'center',
      });

    const buffer = await pipeline.toFormat(format, { quality }).toBuffer();
    const metadata = await sharp(buffer).metadata();
    const formatStr = String(metadata.format ?? format);

    return {
      buffer,
      mimeType: getMimeType(formatStr),
      width: metadata.width ?? 0,
      height: metadata.height ?? 0,
      format: formatStr,
    };
  }
}