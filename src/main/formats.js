// Recognized file types and the trusted codec names used by the raster worker.
import path from 'node:path';

export const encodedFormats = Object.freeze({
  jpeg: { extension: '.jpg', extensions: ['.jpg', '.jpeg', '.jpe', '.jfif'] },
  png: { extension: '.png', extensions: ['.png'] },
  webp: { extension: '.webp', extensions: ['.webp'] },
  avif: { extension: '.avif', extensions: ['.avif'] },
  tiff: { extension: '.tif', extensions: ['.tif', '.tiff'] },
  gif: { extension: '.gif', extensions: ['.gif'] },
  bmp: { extension: '.bmp', extensions: ['.bmp'], alternate: 'BMP3' },
  ico: { extension: '.ico', extensions: ['.ico'], alternate: 'ICO' },
  jxl: { extension: '.jxl', extensions: ['.jxl'], alternate: 'JXL' },
  jp2: { extension: '.jp2', extensions: ['.jp2'], alternate: 'JP2' },
  tga: { extension: '.tga', extensions: ['.tga'], alternate: 'TGA' },
  qoi: { extension: '.qoi', extensions: ['.qoi'], alternate: 'QOI' },
});

const nativeImages = new Set([
  'avif', 'gif', 'jpe', 'jpeg', 'jfif', 'jpg', 'png', 'apng', 'svg', 'svgz', 'tif', 'tiff', 'webp',
]);

export const extraDecoders = Object.freeze({
  '3fr': '3FR', arw: 'ARW', bmp: 'BMP', cr2: 'CR2', cr3: 'CR3', crw: 'CRW', cur: 'CUR',
  dcm: 'DCM', dcr: 'DCR', dds: 'DDS', dib: 'BMP', dng: 'DNG', erf: 'ERF', exr: 'EXR',
  fff: 'FFF', fit: 'FITS', fits: 'FITS', hdr: 'HDR', heic: 'HEIC', heif: 'HEIF', ico: 'ICO',
  j2c: 'J2C', j2k: 'J2K', jp2: 'JP2', jpc: 'JPC', jpf: 'JP2', jpx: 'JP2', jxl: 'JXL',
  k25: 'K25', kdc: 'KDC', mef: 'MEF', mpo: 'MPO', mrw: 'MRW', nef: 'NEF', nrw: 'NRW',
  orf: 'ORF', pam: 'PAM', pbm: 'PBM', pcx: 'PCX', pef: 'PEF', pgm: 'PGM', pnm: 'PNM',
  ppm: 'PPM', psb: 'PSB', psd: 'PSD', qoi: 'QOI', raf: 'RAF', rw2: 'RW2', rwl: 'RWL',
  sr2: 'SR2', srf: 'SRF', srw: 'SRW', tga: 'TGA', wbmp: 'WBMP', x3f: 'X3F', xbm: 'XBM',
  xcf: 'XCF', xpm: 'XPM',
});

const documents = new Set([
  'pdf', 'docx', 'docm', 'xlsx', 'xlsm', 'pptx', 'pptm', 'odt', 'ods', 'odp', 'txt', 'md', 'csv', 'tsv',
]);

export function extensionOf(fileName) {
  return path.extname(fileName).slice(1).toLowerCase();
}

export function fileKind(fileName) {
  const extension = extensionOf(fileName);
  if (nativeImages.has(extension) || Object.hasOwn(extraDecoders, extension)) return 'image';
  if (documents.has(extension)) return 'document';
  if (extension === 'zip') return 'archive';
  return undefined;
}

export const supportedExtensions = Object.freeze({
  images: [...new Set([...nativeImages, ...Object.keys(extraDecoders)])].sort(),
  documents: [...documents].sort(),
  archives: ['zip'],
});
