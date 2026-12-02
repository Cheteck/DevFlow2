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

export interface ImageProcessingPort {
  getMetadata(input: ImageInput): Promise<ImageMetadata>;

  resize(input: ImageInput, options: ResizeOptions): Promise<ProcessedImage>;

  convert(input: ImageInput, options: ConvertOptions): Promise<ProcessedImage>;

  generateThumbnail(input: ImageInput, options: ThumbnailOptions): Promise<ProcessedImage>;

  processForGallery(input: ImageInput, options: GalleryProcessingOptions): Promise<GalleryResult>;

  processForAvatar(input: ImageInput, options: AvatarProcessingOptions): Promise<ProcessedImage>;

  processForCover(input: ImageInput, options: CoverProcessingOptions): Promise<ProcessedImage>;
}