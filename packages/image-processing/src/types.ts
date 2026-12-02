export interface ImageInput {
  buffer: Buffer;
  mimeType: string;
  filename?: string;
}

export interface ImageMetadata {
  width: number;
  height: number;
  format: string;
  hasAlpha: boolean;
  exif?: Record<string, unknown>;
}

export interface ResizeOptions {
  width?: number;
  height?: number;
  fit?: 'cover' | 'contain' | 'fill' | 'inside' | 'outside';
  position?: 'center' | 'top' | 'bottom' | 'left' | 'right' | 'entropy' | 'attention';
  withoutEnlargement?: boolean;
}

export interface ConvertOptions {
  format: 'webp' | 'avif' | 'jpeg' | 'png';
  quality?: number;
  lossless?: boolean;
}

export interface ThumbnailOptions {
  maxDimension: number;
  format?: 'webp' | 'jpeg';
  quality?: number;
}

export interface GalleryProcessingOptions {
  thumbnail: ThumbnailOptions;
  variants: Array<{
    suffix: string;
    width: number;
    height?: number;
    format?: 'webp' | 'jpeg';
  }>;
}

export interface ProcessedImage {
  buffer: Buffer;
  mimeType: string;
  width: number;
  height: number;
  format: string;
}

export interface GalleryResult {
  original: ProcessedImage;
  thumbnail: ProcessedImage;
  variants: Record<string, ProcessedImage>;
}

export interface AvatarProcessingOptions {
  size: number;
  format?: 'webp' | 'jpeg';
  quality?: number;
}

export interface CoverProcessingOptions {
  width: number;
  height: number;
  format?: 'webp' | 'jpeg';
  quality?: number;
}