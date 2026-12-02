import type { ImageProcessingPort } from './image-processing.port.js';
import type {
  ImageInput,
  ImageMetadata,
  GalleryProcessingOptions,
  GalleryResult,
  AvatarProcessingOptions,
  CoverProcessingOptions,
  ProcessedImage,
  ThumbnailOptions,
  ResizeOptions,
  ConvertOptions,
} from './types.js';

export interface ImageProcessingConfig {
  defaultGalleryOptions?: GalleryProcessingOptions;
  defaultAvatarOptions?: AvatarProcessingOptions;
  defaultCoverOptions?: CoverProcessingOptions;
}

export const DEFAULT_GALLERY_OPTIONS: GalleryProcessingOptions = {
  thumbnail: { maxDimension: 300, format: 'webp', quality: 80 },
  variants: [
    { suffix: 'lg', width: 1200, format: 'webp' },
    { suffix: 'md', width: 800, format: 'webp' },
    { suffix: 'sm', width: 400, format: 'webp' },
  ],
};

export const DEFAULT_AVATAR_OPTIONS: AvatarProcessingOptions = {
  size: 200,
  format: 'webp',
  quality: 80,
};

export const DEFAULT_COVER_OPTIONS: CoverProcessingOptions = {
  width: 1200,
  height: 400,
  format: 'webp',
  quality: 80,
};

export class ImageProcessingService implements ImageProcessingPort {
  constructor(
    private readonly adapter: ImageProcessingPort,
    private readonly config: ImageProcessingConfig = {}
  ) {}

  async getMetadata(input: ImageInput): Promise<ImageMetadata> {
    return this.adapter.getMetadata(input);
  }

  async resize(input: ImageInput, options: ResizeOptions): Promise<ProcessedImage> {
    return this.adapter.resize(input, options);
  }

  async convert(input: ImageInput, options: ConvertOptions): Promise<ProcessedImage> {
    return this.adapter.convert(input, options);
  }

  async generateThumbnail(input: ImageInput, options: ThumbnailOptions): Promise<ProcessedImage> {
    return this.adapter.generateThumbnail(input, options);
  }

  async processForGallery(input: ImageInput, options?: Partial<GalleryProcessingOptions>): Promise<GalleryResult> {
    const mergedOptions: GalleryProcessingOptions = {
      ...DEFAULT_GALLERY_OPTIONS,
      ...this.config.defaultGalleryOptions,
      ...options,
      thumbnail: {
        ...DEFAULT_GALLERY_OPTIONS.thumbnail,
        ...this.config.defaultGalleryOptions?.thumbnail,
        ...options?.thumbnail,
      },
      variants: options?.variants ?? this.config.defaultGalleryOptions?.variants ?? DEFAULT_GALLERY_OPTIONS.variants,
    };
    return this.adapter.processForGallery(input, mergedOptions);
  }

  async processForAvatar(input: ImageInput, options?: Partial<AvatarProcessingOptions>): Promise<ProcessedImage> {
    const mergedOptions: AvatarProcessingOptions = {
      ...DEFAULT_AVATAR_OPTIONS,
      ...this.config.defaultAvatarOptions,
      ...options,
    };
    return this.adapter.processForAvatar(input, mergedOptions);
  }

  async processForCover(input: ImageInput, options?: Partial<CoverProcessingOptions>): Promise<ProcessedImage> {
    const mergedOptions: CoverProcessingOptions = {
      ...DEFAULT_COVER_OPTIONS,
      ...this.config.defaultCoverOptions,
      ...options,
    };
    return this.adapter.processForCover(input, mergedOptions);
  }

  async validateImage(input: ImageInput): Promise<{ valid: boolean; error?: string }> {
    try {
      const metadata = await this.adapter.getMetadata(input);
      if (metadata.width === 0 || metadata.height === 0) {
        return { valid: false, error: 'Invalid image dimensions' };
      }
      return { valid: true };
    } catch (error) {
      return { valid: false, error: error instanceof Error ? error.message : 'Invalid image file' };
    }
  }

  async getSupportedFormats(): Promise<string[]> {
    return ['jpeg', 'png', 'webp', 'avif'];
  }

  async getMaxDimensions(): Promise<{ width: number; height: number }> {
    return { width: 16384, height: 16384 };
  }
}