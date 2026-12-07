// Rasterize the first PDF page with PDF.js using bundled local fonts and maps.
import { createRequire } from 'node:module';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { maxPreviewDimension } from './draw.js';

const require = createRequire(import.meta.url);
const resourceRoot = path.dirname(require.resolve('pdfjs-dist/package.json'));
const resource = directory => `${path.join(resourceRoot, directory).replaceAll('\\', '/')}/`;
const LABELS = {
  Title: 'Název', Subject: 'Předmět', Author: 'Autor', Keywords: 'Klíčová slova', Creator: 'Vytvořeno v aplikaci',
  Producer: 'Producent PDF', CreationDate: 'Vytvořeno', ModDate: 'Změněno', PDFFormatVersion: 'Verze PDF',
};

export async function renderPdf(bytes, options) {
  const { getDocument, VerbosityLevel, PasswordException } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    cMapUrl: resource('cmaps'),
    standardFontDataUrl: resource('standard_fonts'),
    wasmUrl: resource('wasm'),
    iccUrl: resource('iccs'),
    useWorkerFetch: false,
    useSystemFonts: false,
    isEvalSupported: false,
    verbosity: VerbosityLevel.ERRORS,
    maxImageSize: 64_000_000,
    canvasMaxAreaInBytes: 64_000_000,
    enableXfa: false,
  });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const original = page.getViewport({ scale: 1 });
    if (!Number.isFinite(original.width) || !Number.isFinite(original.height) || original.width <= 0 || original.height <= 0) {
      throw new Error('První stránka PDF nemá platné rozměry.');
    }
    const scale = maxPreviewDimension(options) / Math.max(original.width, original.height);
    const viewport = page.getViewport({ scale });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
    const { info } = await pdf.getMetadata().catch(() => ({}));
    const metadata = { 'Počet stran': pdf.numPages,
      'Rozměry stránky': `${(original.width * 25.4 / 72).toFixed(1)} × ${(original.height * 25.4 / 72).toFixed(1)} mm` };
    for (const [key, label] of Object.entries(LABELS)) {
      if (typeof info?.[key] === 'string' && info[key].trim()) metadata[label] = info[key].trim().slice(0, 512);
    }
    return { bytes: await canvas.encode('png'), mime: 'image/png', info: {
      format: 'PDF', width: canvas.width, height: canvas.height, pages: pdf.numPages, metadata,
    } };
  } catch (error) {
    if (error instanceof PasswordException) throw new Error('PDF je chráněno heslem.');
    throw error;
  } finally {
    await task.destroy();
  }
}
