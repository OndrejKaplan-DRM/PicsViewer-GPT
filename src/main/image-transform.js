// Validate export operations and apply them in oriented image coordinates.
import { ensurePixels, MAX_DIMENSION } from './raster-limits.js';
import { sharpImage } from './image-source.js';
import { encodedFormats } from './formats.js';

function checkedInteger(value, minimum, maximum, label) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${label} musí být celé číslo v rozsahu ${minimum}–${maximum}.`);
  }
  return value;
}

function cropArea(crop, info) {
  if (!crop) return undefined;
  const left = checkedInteger(crop.x, 0, info.width - 1, 'X ořezu');
  const top = checkedInteger(crop.y, 0, info.height - 1, 'Y ořezu');
  const width = checkedInteger(crop.width, 1, info.width - left, 'Šířka ořezu');
  const height = checkedInteger(crop.height, 1, info.height - top, 'Výška ořezu');
  return { left, top, width, height };
}

function getDepth(format, value, info) {
  const support16 = ['png', 'tiff', 'jxl', 'jp2'].includes(format);
  if (value === 'original' || value == null) {
    if (format === 'png' && info.palette && [1, 2, 4].includes(info.depth)) return info.depth;
    return support16 && info.depth >= 16 ? 16 : 8;
  }
  if (value === 8 || (value === 16 && support16) || (format === 'png' && [1, 2, 4].includes(value))) {
    return value;
  }
  throw new Error('Zvolený výstupní formát nepodporuje tuto bitovou hloubku.');
}

function encoderOptions(format, options, info) {
  const depth = getDepth(format, options.depth, info);
  const quality = checkedInteger(options.quality ?? 90, 1, 100, 'Kvalita');
  let palette;
  if (options.palette != null) {
    if (!['png', 'gif'].includes(format) || depth === 16) throw new Error('Tento výstup nepodporuje paletu.');
    palette = checkedInteger(options.palette, 2, 256, 'Počet barev');
  }
  if (format === 'png' && depth === 8 && info.palette && (options.depth === 'original' || options.depth == null)) {
    palette ??= 256;
  }
  if (depth < 8) palette = Math.min(palette ?? 256, 2 ** depth);
  return { depth, quality, palette };
}

function resizeArea(crop, info, options, switched, format) {
  const width = options.width == null ? undefined : checkedInteger(options.width, 1, MAX_DIMENSION, 'Šířka');
  const height = options.height == null ? undefined : checkedInteger(options.height, 1, MAX_DIMENSION, 'Výška');
  const oriented = crop ?? info;
  const ratio = switched ? oriented.height / oriented.width : oriented.width / oriented.height;
  let outWidth = width ?? (height ? Math.max(1, Math.round(height * ratio)) : (switched ? oriented.height : oriented.width));
  let outHeight = height ?? (width ? Math.max(1, Math.round(width / ratio)) : (switched ? oriented.width : oriented.height));
  let downscale = false;
  if (format === 'ico' && Math.max(outWidth, outHeight) > 256) {
    if (width || height) throw new Error('Ikona ICO může mít nejvýše 256 × 256 pixelů.');
    const scale = 256 / Math.max(outWidth, outHeight);
    outWidth = Math.max(1, Math.round(outWidth * scale));
    outHeight = Math.max(1, Math.round(outHeight * scale));
    downscale = true;
  }
  ensurePixels(outWidth, outHeight);
  if (!width && !height && !downscale) return undefined;
  return switched ? { width: outHeight, height: outWidth } : { width: outWidth, height: outHeight };
}

function colourspace(format, color, depth, info) {
  if (color === 'grayscale' || (color === 'original' && /^(b-w|gr[ae]y\d*)$/i.test(info.colorSpace))) {
    return depth === 16 ? 'grey16' : 'b-w';
  }
  if (color === 'original' && depth === 8 && ['jpeg', 'tiff'].includes(format) && /^cmyk$/i.test(info.colorSpace)) {
    return 'cmyk';
  }
  return depth === 16 ? 'rgb16' : 'srgb';
}

export function imageTransform(picture, format, options) {
  const { info, input } = picture;
  const crop = cropArea(options.crop, info);
  const rotation = options.rotate ?? 0;
  if (![0, 90, 180, 270].includes(rotation)) throw new Error('Otočení musí být 0°, 90°, 180° nebo 270°.');
  const color = options.color ?? 'original';
  if (!['original', 'rgb', 'grayscale'].includes(color)) throw new Error('Neplatný barevný režim.');
  const resize = resizeArea(crop, info, options, rotation % 180 !== 0, format);
  const { depth, quality, palette } = encoderOptions(format, options, info);
  const pipeline = sharpImage(input).autoOrient().timeout({ seconds: 25 });
  if (crop) pipeline.extract(crop);
  // Resize before Sharp's rotation stage, using the axes that exist at that stage.
  if (resize) pipeline.resize({ ...resize, fit: 'fill' });
  if (options.flip) pipeline.flip();
  if (options.flop) pipeline.flop();
  if (rotation) pipeline.rotate(rotation);
  if (['jpeg', 'bmp'].includes(format) && info.alpha) pipeline.flatten({ background: '#ffffff' });
  pipeline.toColourspace(colourspace(format, color, depth, info));
  if (options.keepMetadata && !encodedFormats[format].alternate) pipeline.keepMetadata();
  const common = { quality };
  const png = palette ? { palette: true, colours: palette, effort: 3 } : { compressionLevel: 5 };
  switch (format) {
    case 'jpeg': pipeline.jpeg(common); break;
    case 'png': pipeline.png(png); break;
    case 'webp': pipeline.webp({ ...common, lossless: options.lossless === true }); break;
    case 'avif': pipeline.avif({ ...common, effort: 3, lossless: options.lossless === true }); break;
    case 'tiff': pipeline.tiff({ compression: 'lzw' }); break;
    case 'gif': pipeline.gif({ colours: palette ?? 256, effort: 3 }); break;
    default: pipeline.png({ compressionLevel: 2 }); break;
  }
  return pipeline;
}
