// Shared pixel and output-size bounds for native and WebAssembly raster codecs.
export const MAX_DIMENSION = 32_768;
export const MAX_PIXELS = 120_000_000;
export const MAX_FALLBACK_BYTES = 192 * 1024 * 1024;
const MAX_DISPLAY_PIXELS = 36_000_000;
const MAX_DISPLAY_DIMENSION = 12_000;

export function ensurePixels(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_PIXELS) {
    throw new Error('Rozměry obrázku překračují limit aplikace.');
  }
}

export function previewSize(width, height, options) {
  const maxDimension = options.full ? MAX_DISPLAY_DIMENSION : Math.min(4096, Math.max(64, Number(options.maxSize) || 1600));
  const ratio = Math.min(1, maxDimension / width, maxDimension / height, Math.sqrt(MAX_DISPLAY_PIXELS / (width * height)));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}
