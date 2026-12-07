// Run less common raster codecs away from Electron's event loop in a bounded WASM instance.
import { readFile, stat } from 'node:fs/promises';
import { parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import {
  ColorSpace, ColorType, ConfigurationFiles, DensityUnit, ImageMagick, MagickFormat, MagickReadSettings,
  Orientation, ResourceLimits, initializeImageMagick,
} from '@imagemagick/magick-wasm';
import { encodedFormats, extraDecoders } from './formats.js';
import { ensurePixels, MAX_DIMENSION, MAX_FALLBACK_BYTES, MAX_PIXELS, previewSize } from './raster-limits.js';

const allowedFormats = new Set([
  ...Object.values(extraDecoders),
  ...Object.values(encodedFormats).map(format => format.alternate).filter(Boolean),
]);
const colorNames = new Map(Object.entries(ColorSpace).map(([name, value]) => [value, name]));
const config = ConfigurationFiles.default;
config.policy.data = `<?xml version="1.0"?>
<policymap>
  <policy domain="delegate" rights="none" pattern="*" />
  <policy domain="filter" rights="none" pattern="*" />
  <policy domain="path" rights="none" pattern="@*" />
  <policy domain="coder" rights="none" pattern="{EPHEMERAL,HTTP,HTTPS,URL,FTP,PDF,PS,PS2,PS3,EPS,SVG,MVG,MSL,TEXT,LABEL,CAPTION}" />
</policymap>`;
const library = initializeImageMagick(
  await readFile(fileURLToPath(import.meta.resolve('@imagemagick/magick-wasm/magick.wasm'))), config,
);
await library;
ResourceLimits.width = BigInt(MAX_DIMENSION);
ResourceLimits.height = BigInt(MAX_DIMENSION);
ResourceLimits.area = BigInt(MAX_PIXELS);
ResourceLimits.memory = 512n * 1024n * 1024n;
ResourceLimits.maxMemoryRequest = 256n * 1024n * 1024n;
ResourceLimits.maxProfileSize = 12n * 1024n * 1024n;
ResourceLimits.disk = 0n;
ResourceLimits.listLength = 256n;
ResourceLimits.time = 18n;

async function getBytes(source) {
  if (typeof source !== 'string') {
    if (source.byteLength > MAX_FALLBACK_BYTES) throw new Error('Soubor je pro tento dekodér příliš velký.');
    return source;
  }
  if ((await stat(source)).size > MAX_FALLBACK_BYTES) throw new Error('Soubor je pro tento dekodér příliš velký.');
  return readFile(source);
}

function infoFor(image, frameCount, orientation) {
  const density = image.density;
  return {
    format: image.format, width: image.width, height: image.height, depth: image.depth,
    colorSpace: colorNames.get(image.colorSpace) ?? String(image.colorSpace),
    orientation: orientation || null, frames: frameCount, alpha: image.hasAlpha,
    channels: image.channelCount,
    dpi: density.units === DensityUnit.PixelsPerInch ? density.x : (
      density.units === DensityUnit.PixelsPerCentimeter ? Math.round(density.x * 2.54) : null
    ),
    metadata: {},
  };
}

function prepare(image, frames, options, retainPixels) {
  const orientation = image.orientation;
  image.autoOrient();
  const info = infoFor(image, frames, orientation);
  ensurePixels(info.width, info.height);
  if (!retainPixels) {
    const size = previewSize(info.width, info.height, options);
    if (size.width < info.width || size.height < info.height) image.resize(size.width, size.height);
  }
  if (image.orientation !== Orientation.TopLeft) image.orientation = Orientation.TopLeft;
  const format = retainPixels ? MagickFormat.Tiff : MagickFormat.Png;
  if (!retainPixels) image.settings.setDefine(MagickFormat.Png, 'compression-level', 1);
  return image.write(format, data => ({ bytes: Uint8Array.from(data), info }));
}

function bmpContainer(bytes) {
  if (bytes.length < 12 || (bytes[0] === 0x42 && bytes[1] === 0x4d)) return bytes;
  const dib = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerSize = dib.readUInt32LE(0);
  if (![12, 40, 52, 56, 108, 124].includes(headerSize) || dib.length < headerSize) return bytes;
  const core = headerSize === 12;
  const bits = dib.readUInt16LE(core ? 10 : 14);
  const colors = (core ? 0 : dib.readUInt32LE(32)) || (bits <= 8 ? 2 ** bits : 0);
  const compression = core ? 0 : dib.readUInt32LE(16);
  const maskBytes = headerSize === 40 && [3, 6].includes(compression) ? (compression === 6 ? 16 : 12) : 0;
  const pixelOffset = headerSize + maskBytes + colors * (core ? 3 : 4);
  if (pixelOffset >= dib.length) return bytes;
  const header = Buffer.alloc(14);
  header.write('BM');
  header.writeUInt32LE(header.length + dib.length, 2);
  header.writeUInt32LE(header.length + pixelOffset, 10);
  return Buffer.concat([header, dib]);
}

function decode(bytes, format, options, retainPixels) {
  if (format === MagickFormat.Ico || format === MagickFormat.Cur) {
    return ImageMagick.readCollection(bytes, new MagickReadSettings({ format }), images => {
      let largest = images[0];
      for (const candidate of images) {
        if (candidate.width * candidate.height > largest.width * largest.height) largest = candidate;
      }
      return prepare(largest, images.length, options, retainPixels);
    });
  }
  const settings = new MagickReadSettings({ format, frameIndex: 0, frameCount: 1 });
  const input = format === MagickFormat.Bmp ? bmpContainer(bytes) : bytes;
  return ImageMagick.read(input, settings, image => prepare(image, 1, options, retainPixels));
}

function encode(bytes, format, options) {
  return ImageMagick.read(bytes, MagickFormat.Png, image => {
    if (format === MagickFormat.Bmp3) image.colorType = ColorType.TrueColor;
    if (format === MagickFormat.Jxl || format === MagickFormat.Jp2) {
      image.quality = options.lossless === true ? 100 : options.quality ?? 90;
    }
    return image.write(format, data => ({ bytes: Uint8Array.from(data) }));
  });
}

parentPort.on('message', async ({ operation, source, format, options, retainPixels }) => {
  try {
    if (!allowedFormats.has(format)) throw new Error('Tento rastrový formát není dostupný.');
    const input = await getBytes(source);
    const result = operation === 'decode' ? decode(input, format, options, retainPixels) : encode(input, format, options);
    parentPort.postMessage(result, [result.bytes.buffer]);
  } catch (error) {
    parentPort.postMessage({ error: error.message });
  }
});
