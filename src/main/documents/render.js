// Turn a bounded local document source into a PNG and an information record.
import { open } from 'node:fs/promises';
import { renderOffice } from './draw.js';
import { officeText, plainText } from './office-text.js';
import { delimitedSheet, officeSheet } from './office-sheet.js';
import { packageMetadata, withPackage } from './package-reader.js';

const MAX_PDF_BYTES = 160 * 1024 * 1024;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const OFFICE_FORMATS = { DOCX: 'DOCX', DOCM: 'DOCX', XLSX: 'XLSX', XLSM: 'XLSX', PPTX: 'PPTX', PPTM: 'PPTX',
  ODT: 'ODT', ODS: 'ODS', ODP: 'ODP' };
const TEXT_FORMATS = new Set(['TXT', 'MD', 'CSV', 'TSV']);

async function fileBytes(source, cap, wholeFile) {
  if (typeof source !== 'string') {
    if (wholeFile && source.length > cap) throw new Error('Dokument je příliš velký pro náhled.');
    return source.subarray(0, cap);
  }
  const file = await open(source, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || (wholeFile && stat.size > cap)) throw new Error('Dokument je příliš velký pro náhled.');
    const buffer = Buffer.alloc(Math.min(stat.size, cap));
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    return buffer.subarray(0, offset);
  } finally {
    await file.close();
  }
}

function decodeText(bytes) {
  const bom = bytes[0] * 256 + bytes[1];
  if (bom === 0xfffe) return new TextDecoder('utf-16le').decode(bytes);
  if (bom === 0xfeff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    // Leave room for a trailing UTF-8 sequence when the text preview stops at the byte cap.
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: bytes.length === MAX_TEXT_BYTES });
  } catch {
    return new TextDecoder('windows-1250').decode(bytes);
  }
}

function commaOrSemicolon(text) {
  let commas = 0;
  let semicolons = 0;
  let quoted = false;
  for (const char of text.slice(0, 8000)) {
    if (char === '"') quoted = !quoted;
    if (quoted) continue;
    if (char === '\r' || char === '\n') break;
    if (char === ',') commas++;
    if (char === ';') semicolons++;
  }
  return semicolons > commas ? ';' : ',';
}

export async function renderDocument(source, format, options) {
  if (format === 'PDF') {
    const { renderPdf } = await import('./pdf.js');
    return renderPdf(await fileBytes(source, MAX_PDF_BYTES, true), options);
  }
  let data;
  let metadata;
  if (TEXT_FORMATS.has(format)) {
    const text = decodeText(await fileBytes(source, MAX_TEXT_BYTES, false));
    data = format === 'CSV' || format === 'TSV'
      ? delimitedSheet(text, format === 'TSV' ? '\t' : commaOrSemicolon(text)) : plainText(text);
    metadata = { 'Náhled': data.rows ? 'První řádky tabulky' : 'Začátek textu' };
  } else if (Object.hasOwn(OFFICE_FORMATS, format)) {
    const normalized = OFFICE_FORMATS[format];
    const isSheet = normalized === 'XLSX' || normalized === 'ODS';
    ({ data, metadata } = await withPackage(source, async read => ({
      data: await (isSheet ? officeSheet(read, normalized) : officeText(read, normalized)),
      metadata: await packageMetadata(read, normalized.startsWith('OD')),
    })));
    metadata['Náhled'] = data.rows ? 'Rekonstrukce prvního listu' : data.slide ? 'Text prvního snímku' : 'Rekonstrukce první strany';
    if (data.name) metadata.List = data.name;
  } else {
    throw new Error('Tento formát dokumentu nemá náhled.');
  }
  const { bytes, width, height } = await renderOffice(data, options);
  return { bytes, mime: 'image/png', info: { format, width, height, metadata } };
}
