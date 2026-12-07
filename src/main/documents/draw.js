// Render a readable paper or spreadsheet preview from extracted document content.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { MAX_COLUMNS, MAX_ROWS } from './office-sheet.js';

const PAPER = { width: 798, height: 1128 };
const SLIDE = { width: 1072, height: 603 };
const GRID = { width: 1186, height: 968 };
const SANS = '"Segoe UI", Arial, "DejaVu Sans", sans-serif';

export function maxPreviewDimension(options = {}) {
  const requested = Number(options.maxDimension ?? options.maxSize);
  return Number.isFinite(requested) && requested > 0
    ? Math.max(64, Math.min(4096, Math.round(requested)))
    : options.fullResolution || options.full ? 3072 : 1440;
}

function wrap(context, text, width) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      if (line && context.measureText(`${line} ${word}`).width > width) {
        lines.push(line);
        line = '';
      }
      if (context.measureText(word).width > width) {
        for (const char of word) {
          if (context.measureText(line + char).width > width) {
            lines.push(line);
            line = '';
          }
          line += char;
        }
      } else {
        line = line ? `${line} ${word}` : word;
      }
    }
    lines.push(line);
  }
  return lines;
}

async function paper(context, data, size) {
  const margin = data.slide ? 78 : 74;
  const contentWidth = size.width - 2 * margin;
  let y = margin;
  context.fillStyle = '#17212b';
  context.textBaseline = 'top';
  for (const paragraph of data.paragraphs) {
    const heading = paragraph.heading || (data.slide && y === margin);
    const fontSize = heading ? (data.slide ? 36 : 24) : (data.slide ? 25 : 17);
    const lineHeight = fontSize * 1.3;
    context.font = `${heading ? 'bold ' : ''}${fontSize}px ${SANS}`;
    const text = paragraph.text || !paragraph.images?.length ? wrap(context, paragraph.text, contentWidth) : [];
    for (const line of text) {
      if (y + lineHeight > size.height - margin) return;
      context.fillText(line, margin, y);
      y += lineHeight;
    }
    for (const { id, width } of paragraph.images ?? []) {
      const bytes = data.images?.get(id);
      const remaining = size.height - margin - y;
      if (!bytes || remaining < 16) continue;
      const image = await loadImage(bytes);
      const ratio = Math.min((width ?? image.width) / image.width, contentWidth / image.width, remaining / image.height);
      context.drawImage(image, margin, y, image.width * ratio, image.height * ratio);
      y += image.height * ratio;
    }
    y += heading ? 8 : 3;
  }
}

function grid(context, data, size) {
  const margin = 30;
  const rowHeader = 47;
  const left = margin + rowHeader;
  const top = 60;
  const rowHeight = 28;
  const columnWidth = (size.width - left - margin) / MAX_COLUMNS;
  const rowCount = Math.max(12, Math.min(MAX_ROWS, data.rows.length));
  const bottom = top + rowHeight * (rowCount + 1);
  context.fillStyle = '#e9edf0';
  context.fillRect(margin, top, size.width - 2 * margin, rowHeight);
  context.fillRect(margin, top, rowHeader, bottom - top);
  context.fillStyle = '#253543';
  context.font = `bold 17px ${SANS}`;
  context.textBaseline = 'middle';
  context.fillText(data.name ?? 'Tabulka', margin, 35, size.width - 2 * margin);
  context.font = `14px ${SANS}`;
  context.strokeStyle = '#c9d1da';
  context.beginPath();
  context.moveTo(margin + 0.5, top + 0.5);
  context.lineTo(margin + 0.5, bottom + 0.5);
  for (let column = 0; column <= MAX_COLUMNS; column++) {
    const x = Math.round(left + columnWidth * column) + 0.5;
    context.moveTo(x, top + 0.5);
    context.lineTo(x, bottom + 0.5);
    if (column < MAX_COLUMNS) context.fillText(String.fromCharCode(65 + column), x + 7, top + rowHeight / 2);
  }
  for (let row = 0; row <= rowCount + 1; row++) {
    const y = top + rowHeight * row + 0.5;
    context.moveTo(margin + 0.5, y);
    context.lineTo(size.width - margin + 0.5, y);
  }
  context.stroke();
  for (let row = 0; row < rowCount; row++) {
    const y = top + rowHeight * (row + 1);
    context.fillText(String(row + 1), margin + 7, y + rowHeight / 2);
    for (let col = 0; col < MAX_COLUMNS; col++) {
      const value = data.rows[row]?.[col];
      if (!value) continue;
      const x = left + col * columnWidth;
      context.save();
      context.beginPath();
      context.rect(x + 4, y + 1, columnWidth - 8, rowHeight - 2);
      context.clip();
      context.fillText(value.replaceAll(/\s+/g, ' '), x + 6, y + rowHeight / 2);
      context.restore();
    }
  }
}

export async function renderOffice(data, options) {
  const dimensions = data.rows ? GRID : data.slide ? SLIDE : PAPER;
  const scale = maxPreviewDimension(options) / Math.max(dimensions.width, dimensions.height);
  const canvas = createCanvas(Math.ceil(dimensions.width * scale), Math.ceil(dimensions.height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.scale(scale, scale);
  if (data.rows) grid(context, data, dimensions);
  else await paper(context, data, dimensions);
  return { bytes: await canvas.encode('png'), width: canvas.width, height: canvas.height };
}
