export type {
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

export type { ImageProcessingPort } from './image-processing.port.js';

export { SharpAdapter } from './sharp-adapter.js';

export { ImageProcessingService, DEFAULT_GALLERY_OPTIONS, DEFAULT_AVATAR_OPTIONS, DEFAULT_COVER_OPTIONS } from './image-processing.service.js';