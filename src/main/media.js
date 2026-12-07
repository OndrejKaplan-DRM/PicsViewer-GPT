// Render normal and animated previews with technical information for the viewer.
import { pictureSource, sharpImage } from './image-source.js';
import { pictureTags } from './raster-info.js';
import { previewSize } from './raster-limits.js';

export { encodedFormats, supportedExtensions } from './formats.js';
export { exportImage, exportBatch } from './image-export.js';

const animatedFormats = new Set(['gif', 'webp']);

function animatedPreview({ meta, info, alternate }, options, size) {
  return !alternate && animatedFormats.has(meta.format) && options.animate !== false &&
    options.metadata !== false && info.frames > 1 && info.frames <= 100 &&
    info.width * info.height * info.frames <= 32_000_000 && size.width * size.height * info.frames <= 15_000_000;
}

export async function imagePreview(entry, options = {}) {
  const picture = await pictureSource(entry, options);
  const { input, original, info, alternate } = picture;
  if (options.metadata !== false) info.metadata = await pictureTags(original);
  const size = previewSize(info.width, info.height, options);
  const animated = animatedPreview(picture, options, size);
  const pipeline = sharpImage(input, { pages: animated ? -1 : 1 }).autoOrient().timeout({ seconds: 12 });
  if (!alternate && (size.width < info.width || size.height < info.height)) {
    pipeline.resize(size.width, size.height, { fit: 'inside', withoutEnlargement: true });
  }
  const photo = info.format === 'JPEG' && !animated && !options.full;
  if (photo) pipeline.jpeg({ quality: 87 });
  else pipeline.webp({ quality: 88, effort: 1, lossless: Boolean(options.full || info.palette || info.format === 'SVG') });
  const output = await pipeline.toBuffer({ resolveWithObject: true });
  info.previewWidth = output.info.width;
  info.previewHeight = output.info.pageHeight ?? output.info.height;
  info.animated = animated;
  return { bytes: output.data, mime: photo ? 'image/jpeg' : 'image/webp', info };
}
