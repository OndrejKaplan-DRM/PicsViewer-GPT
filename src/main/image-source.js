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
  const input = (extension === 'svg' || extension === 'svgz') ? await svgSource(original, extension === 'svgz') : original;
  const meta = await sharpImage(input).metadata();
  const info = nativeImageInfo(meta);
  ensurePixels(info.width, info.height);
  return { input, original, info, alternate: false, meta };
}
