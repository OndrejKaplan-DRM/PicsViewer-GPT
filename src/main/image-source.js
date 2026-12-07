// Select and validate a source raster before preview or export.
import { readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import sharp from 'sharp';
import { extensionOf, extraDecoders, fileKind } from './formats.js';
import { readSource } from './library.js';
import { nativeImageInfo } from './raster-info.js';
import { ensurePixels, MAX_PIXELS } from './raster-limits.js';
import { rasterJob } from './raster-bridge.js';

const MAX_SVG_BYTES = 8 * 1024 * 1024;
const unzipSvg = promisify(gunzip);
const bufferedFormats = new Set(['gif', 'webp']);

// Keep libvips' memory cache without retaining open files in the portable browser.
sharp.cache({ files: 0 });

export function sharpImage(input, options = {}) {
  return sharp(input, { limitInputPixels: MAX_PIXELS, failOn: 'error', ...options });
}

async function svgSource(source, compressed) {
  if ((typeof source === 'string' ? (await stat(source)).size : source.length) > MAX_SVG_BYTES) {
    throw new Error('Vektorový obrázek překračuje velikostní limit.');
  }
  const bytes = typeof source === 'string' ? await readFile(source) : source;
  return compressed ? unzipSvg(bytes, { maxOutputLength: MAX_SVG_BYTES }) : bytes;
}

function nativeSource(original, extension) {
  if (extension === 'svg' || extension === 'svgz') return svgSource(original, extension === 'svgz');
  // The animation loaders can keep a file-backed source mapped after rendering on Windows.
  if (typeof original === 'string' && bufferedFormats.has(extension)) return readFile(original);
  return original;
}

export async function pictureSource(entry, options = {}, retainPixels = false) {
  const name = entry?.member ?? entry?.path;
  if (typeof name !== 'string' || fileKind(name) !== 'image') throw new Error('Vyberte obrázek.');
  const original = await readSource(entry);
  const extension = extensionOf(name);
  const alternate = Object.hasOwn(extraDecoders, extension) ? extraDecoders[extension] : undefined;
  if (alternate) {
    const decoded = await rasterJob({ operation: 'decode', source: original, format: alternate, options, retainPixels });
    return { input: Buffer.from(decoded.bytes.buffer), original, info: decoded.info, alternate: true };
  }
  const input = await nativeSource(original, extension);
  const meta = await sharpImage(input).metadata();
  const info = nativeImageInfo(meta);
  ensurePixels(info.width, info.height);
  return { input, original: input, info, alternate: false, meta };
}
