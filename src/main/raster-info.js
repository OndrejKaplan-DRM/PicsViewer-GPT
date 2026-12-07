// Present measured technical information and bounded EXIF, IPTC and XMP tags.
import { open } from 'node:fs/promises';
import ExifReader from 'exifreader';

const taggedBytes = 2 * 1024 * 1024;
const depths = Object.freeze({ char: 8, uchar: 8, short: 16, ushort: 16, int: 32, uint: 32,
  float: 32, double: 64, complex: 64, dpcomplex: 128 });
const groups = ['exif', 'iptc', 'xmp', 'icc', 'gps', 'pngText', 'photoshop', 'jfif'];

async function headerBytes(source) {
  if (typeof source !== 'string') return source.subarray(0, taggedBytes);
  const file = await open(source, 'r');
  try {
    const buffer = Buffer.alloc(taggedBytes);
    const { bytesRead } = await file.read(buffer, 0, taggedBytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

export async function pictureTags(source) {
  try {
    const bytes = await headerBytes(source);
    const tags = ExifReader.load(bytes, { expanded: true });
    const metadata = {};
    for (const group of groups) {
      for (const [label, tag] of Object.entries(tags[group] ?? {}).slice(0, 100)) {
        if (label.startsWith('_')) continue;
        const printable = tag?.description ?? tag;
        if (typeof printable === 'number' || typeof printable === 'string') {
          metadata[`${group.toUpperCase()} · ${label}`] = String(printable).slice(0, 1500);
        }
      }
    }
    return metadata;
  } catch {
    return {};
  }
}

export function nativeImageInfo(meta) {
  const dims = meta.autoOrient ?? { width: meta.width, height: meta.height };
  const format = meta.format === 'heif' && meta.compression === 'av1' ? 'AVIF' : meta.format.toUpperCase();
  return {
    format, width: dims.width, height: dims.height, depth: meta.bitsPerSample ?? depths[meta.depth] ?? null,
    colorSpace: meta.space, channels: meta.channels, frames: meta.pages ?? 1, orientation: meta.orientation ?? null,
    dpi: meta.density ?? null, alpha: meta.hasAlpha, profile: meta.hasProfile, palette: meta.isPalette,
    chromaSubsampling: meta.chromaSubsampling ?? null, metadata: {},
  };
}
