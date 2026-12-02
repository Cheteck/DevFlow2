import { describe, it, expect, beforeAll } from 'vitest';
import { SharpAdapter } from './sharp-adapter.js';
import type { ImageInput } from './types.js';

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const JPEG_BASE64 = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2wBDAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwA/AB//2Q==';

function base64ToBuffer(b64: string): Buffer {
  return Buffer.from(b64, 'base64');
}

describe('SharpAdapter', () => {
  let adapter: SharpAdapter;
  let pngInput: ImageInput;
  let jpegInput: ImageInput;

  beforeAll(() => {
    adapter = new SharpAdapter();
    pngInput = { buffer: base64ToBuffer(PNG_BASE64), mimeType: 'image/png' };
    jpegInput = { buffer: base64ToBuffer(JPEG_BASE64), mimeType: 'image/jpeg' };
  });

  describe('getMetadata', () => {
    it('should return metadata for PNG', async () => {
      const metadata = await adapter.getMetadata(pngInput);
      expect(metadata.width).toBe(1);
      expect(metadata.height).toBe(1);
      expect(metadata.format).toBe('png');
    });

    it('should return metadata for JPEG', async () => {
      const metadata = await adapter.getMetadata(jpegInput);
      expect(metadata.width).toBeGreaterThan(0);
      expect(metadata.height).toBeGreaterThan(0);
      expect(metadata.format).toBe('jpeg');
    });
  });

  describe('resize', () => {
    it('should resize image to specified dimensions', async () => {
      const result = await adapter.resize(pngInput, { width: 100, height: 100 });
      expect(result.width).toBe(100);
      expect(result.height).toBe(100);
      expect(result.buffer).toBeInstanceOf(Buffer);
    });

    it('should respect withoutEnlargement option', async () => {
      const result = await adapter.resize(pngInput, { width: 500, height: 500, withoutEnlargement: true });
      expect(result.width).toBe(1);
      expect(result.height).toBe(1);
    });
  });

  describe('convert', () => {
    it('should convert PNG to WebP', async () => {
      const result = await adapter.convert(pngInput, { format: 'webp', quality: 80 });
      expect(result.format).toBe('webp');
      expect(result.mimeType).toBe('image/webp');
    });

    it('should convert JPEG to AVIF', async () => {
      const result = await adapter.convert(jpegInput, { format: 'avif', quality: 60 });
      expect(result.format).toBe('avif');
      expect(result.mimeType).toBe('image/avif');
    });
  });

  describe('generateThumbnail', () => {
    it('should generate thumbnail within max dimension', async () => {
      const result = await adapter.generateThumbnail(jpegInput, { maxDimension: 50, format: 'webp' });
      expect(result.width).toBeLessThanOrEqual(50);
      expect(result.height).toBeLessThanOrEqual(50);
      expect(result.format).toBe('webp');
    });
  });

  describe('processForGallery', () => {
    it('should return original, thumbnail, and variants', async () => {
      const result = await adapter.processForGallery(jpegInput, {
        thumbnail: { maxDimension: 100, format: 'webp' },
        variants: [
          { suffix: 'lg', width: 400 },
          { suffix: 'md', width: 200 },
        ],
      });

      expect(result.original).toBeDefined();
      expect(result.thumbnail).toBeDefined();
      expect(result.variants.lg).toBeDefined();
      expect(result.variants.md).toBeDefined();
      expect(result.variants.lg.width).toBeLessThanOrEqual(400);
      expect(result.variants.md.width).toBeLessThanOrEqual(200);
    });
  });

  describe('processForAvatar', () => {
    it('should create square avatar with cover fit', async () => {
      const result = await adapter.processForAvatar(jpegInput, { size: 100 });
      expect(result.width).toBe(100);
      expect(result.height).toBe(100);
    });
  });

  describe('processForCover', () => {
    it('should create cover with specified dimensions', async () => {
      const result = await adapter.processForCover(jpegInput, { width: 600, height: 200 });
      expect(result.width).toBe(600);
      expect(result.height).toBe(200);
    });
  });
});