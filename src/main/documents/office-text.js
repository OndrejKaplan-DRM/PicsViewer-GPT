// Reconstruct the reading order of the first page or slide from Office text runs.
import { attribute, parseXml, relatedParts } from './package-reader.js';

const MAX_PARAGRAPHS = 140;
const MAX_PARAGRAPH_LENGTH = 2_500;
const MAX_IMAGES = 8;

function paragraphs(xml, format) {
  const lines = [];
  let paragraph;
  let depth = 0;
  let textNodes = 0;
  let finished = false;
  let images = 0;
  let imageWidth;
  const isOpenDocument = format.startsWith('OD');
  const add = value => {
    if (!paragraph || finished) return;
    paragraph.text += value.slice(0, MAX_PARAGRAPH_LENGTH - paragraph.text.length);
  };
  const finish = () => {
    if (paragraph && lines.length < MAX_PARAGRAPHS) lines.push(paragraph);
    paragraph = undefined;
  };
  parseXml(xml, {
    open(name, attrs, qualified) {
      if (finished) return;
      if (isOpenDocument && qualified === 'draw:page') {
        if (++depth > 1) finished = true;
        return;
      }
      if ((format === 'DOCX' && (name === 'lastRenderedPageBreak' || (name === 'br' && attribute(attrs, 'type') === 'page')))
        || (isOpenDocument && qualified === 'text:soft-page-break')) {
        finish();
        finished = true;
        return;
      }
      const startsParagraph = isOpenDocument ? ['text:p', 'text:h'].includes(qualified) : name === 'p';
      if (startsParagraph && lines.length < MAX_PARAGRAPHS) {
        finish();
        paragraph = { text: '', heading: qualified === 'text:h' };
      }
      if (!paragraph) return;
      if (format === 'DOCX' && qualified === 'w:drawing') imageWidth = undefined;
      if (format === 'DOCX' && qualified === 'wp:extent') {
        const widthEmu = Number(attrs.cx);
        if (widthEmu > 0) imageWidth = Math.max(12, widthEmu / 9_525);
      }
      if (format === 'DOCX' && qualified === 'a:blip' && attrs['r:embed'] && images < MAX_IMAGES) {
        paragraph.images ??= [];
        paragraph.images.push({ id: attrs['r:embed'], width: imageWidth });
        images++;
      }
      if (!isOpenDocument && name === 't') textNodes++;
      if (['w:tab', 'text:tab', 'a:tab'].includes(qualified)) add('    ');
      if (['w:br', 'text:line-break', 'a:br'].includes(qualified)) add('\n');
      if (qualified === 'text:s') add(' '.repeat(Math.max(1, Math.min(20, Number(attrs['text:c']) || 1))));
      if (qualified === 'w:pStyle' && /heading|nadpis|title/i.test(attribute(attrs, 'val') ?? '')) paragraph.heading = true;
    },
    text(value) { if (isOpenDocument || textNodes > 0) add(value); },
    close(name, qualified) {
      if (finished) return;
      if (!isOpenDocument && name === 't') textNodes = Math.max(0, textNodes - 1);
      if (isOpenDocument ? ['text:p', 'text:h'].includes(qualified) : name === 'p') finish();
    },
  });
  finish();
  return lines;
}

async function firstSlide(read) {
  const presentation = 'ppt/presentation.xml';
  const relations = await relatedParts(read, presentation);
  let selected;
  parseXml(await read(presentation), {
    open(name, attrs) {
      if (name === 'sldId' && !selected) selected = relations.get(attrs['r:id']);
    },
  });
  return (selected && await read(selected)) || read('ppt/slides/slide1.xml');
}

async function embeddedImages(read, paragraphs) {
  const images = new Map();
  const requested = paragraphs.flatMap(paragraph => paragraph.images ?? []);
  if (!requested.length) return images;
  const links = await relatedParts(read, 'word/document.xml');
  const { default: sharp } = await import('sharp');
  for (const { id } of requested) {
    const target = links.get(id);
    if (!target?.startsWith('word/media/') || !/\.(jpe?g|png)$/i.test(target) || images.has(id)) continue;
    try {
      const input = await read(target, true);
      const png = input?.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
      const jpeg = input?.subarray(0, 3).toString('hex') === 'ffd8ff';
      if (png || jpeg) {
        const decoded = await sharp(input, { limitInputPixels: 32_000_000 }).rotate()
          .resize(1_200, 1_200, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
        images.set(id, decoded);
      }
    } catch {
      // The surrounding document text remains previewable when an attachment is damaged.
    }
  }
  return images;
}

export async function officeText(read, format) {
  const xml = format === 'PPTX' ? await firstSlide(read)
    : await read(format === 'DOCX' ? 'word/document.xml' : 'content.xml');
  if (!xml) throw new Error('V souboru chybí obsah dokumentu.');
  const lines = paragraphs(xml, format);
  const images = format === 'DOCX' ? await embeddedImages(read, lines) : undefined;
  return { paragraphs: lines, slide: ['PPTX', 'ODP'].includes(format), images };
}

export function plainText(text) {
  return { paragraphs: text.split(/\r\n|\n|\r/, MAX_PARAGRAPHS).map(line => ({ text: line.slice(0, MAX_PARAGRAPH_LENGTH) })) };
}
