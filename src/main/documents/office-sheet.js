// Read the first visible spreadsheet sheet and draw bounded rows and columns.
import { attribute, parseXml, relatedParts } from './package-reader.js';

export const MAX_ROWS = 30;
export const MAX_COLUMNS = 8;
const MAX_CELL_LENGTH = 220;

function cellPosition(reference) {
  const match = /^([A-Z]+)([1-9]\d*)$/i.exec(reference ?? '');
  if (!match) return [];
  let column = 0;
  for (const char of match[1].toUpperCase()) column = column * 26 + char.charCodeAt(0) - 64;
  return [Number(match[2]) - 1, column - 1];
}

async function excelSheet(read) {
  const workbook = 'xl/workbook.xml';
  const relations = await relatedParts(read, workbook);
  let sheet;
  parseXml(await read(workbook), {
    open(name, attrs) {
      if (name !== 'sheet' || sheet || (attrs.state && attrs.state !== 'visible')) return;
      sheet = { name: attrs.name, part: relations.get(attrs['r:id']) };
    },
  });
  return sheet ?? { name: 'List 1', part: 'xl/worksheets/sheet1.xml' };
}

function parseExcelCells(xml) {
  const rows = [];
  const shared = new Map();
  let current;
  let capture = false;
  let row = -1;
  let column = -1;
  parseXml(xml, {
    open(name, attrs) {
      if (name === 'row') {
        row = /^[1-9]\d*$/.test(attrs.r ?? '') ? Number(attrs.r) - 1 : row + 1;
        column = -1;
      }
      if (name === 'c') {
        const [explicitRow, explicitColumn] = cellPosition(attrs.r);
        row = explicitRow ?? row;
        column = explicitColumn ?? column + 1;
        if (row >= 0 && row < MAX_ROWS && column >= 0 && column < MAX_COLUMNS) {
          current = { value: '', type: attrs.t };
        }
      }
      if (current && ((name === 'v' && current.type !== 'inlineStr') || (name === 't' && current.type === 'inlineStr'))) {
        capture = true;
      }
    },
    text(value) { if (capture) current.value += value.slice(0, MAX_CELL_LENGTH - current.value.length); },
    close(name) {
      if (name === 'v' || name === 't') capture = false;
      if (name !== 'c' || !current) return;
      rows[row] ??= [];
      rows[row][column] = current.value;
      if (current.type === 's' && /^\d+$/.test(current.value)) {
        const index = Number(current.value);
        rows[row][column] = '';
        if (!shared.has(index)) shared.set(index, []);
        shared.get(index).push([row, column]);
      }
      if (current.type === 'b') rows[row][column] = current.value === '1' ? 'TRUE' : 'FALSE';
      current = undefined;
    },
  });
  return { rows, shared };
}

function fillSharedStrings(xml, rows, shared) {
  let index = -1;
  let value = '';
  let capture = false;
  parseXml(xml, {
    open(name) {
      if (name === 'si') { index++; value = ''; }
      if (name === 't') capture = shared.has(index);
    },
    text(text) { if (capture) value += text.slice(0, MAX_CELL_LENGTH - value.length); },
    close(name) {
      if (name === 't') capture = false;
      if (name === 'si' && shared.has(index)) {
        for (const [row, column] of shared.get(index)) rows[row][column] = value;
      }
    },
  });
}

function repeated(attrs, key, maximum) {
  return Math.max(1, Math.min(maximum, Number(attribute(attrs, key)) || 1));
}

function openDocumentSheet(xml) {
  const rows = [];
  let name = 'List 1';
  let tableDepth = 0;
  let tableSeen = false;
  let row;
  let cell;
  let rowRepeat;
  parseXml(xml, {
    open(tag, attrs, qualified) {
      if (qualified === 'table:table') {
        if (tableSeen && tableDepth === 0) return;
        if (++tableDepth === 1) {
          name = attribute(attrs, 'name') || name;
          tableSeen = true;
        }
      }
      if (tableDepth !== 1 || rows.length >= MAX_ROWS) return;
      if (qualified === 'table:table-row') {
        row = [];
        rowRepeat = repeated(attrs, 'number-rows-repeated', MAX_ROWS);
      }
      if (row && row.length < MAX_COLUMNS && ['table:table-cell', 'table:covered-table-cell'].includes(qualified)) {
        cell = { repeat: repeated(attrs, 'number-columns-repeated', MAX_COLUMNS), text: '',
          base: attribute(attrs, 'string-value') ?? attribute(attrs, 'date-value') ?? attribute(attrs, 'value') ?? attribute(attrs, 'boolean-value') ?? '' };
      }
    },
    text(value) { if (cell) cell.text += value.slice(0, MAX_CELL_LENGTH - cell.text.length); },
    close(tag, qualified) {
      if (qualified === 'table:table' && tableDepth > 0) tableDepth--;
      if (cell && ['table:table-cell', 'table:covered-table-cell'].includes(qualified)) {
        const value = (cell.text.trim() || cell.base).slice(0, MAX_CELL_LENGTH);
        row.push(...Array(Math.floor(Math.min(cell.repeat, MAX_COLUMNS - row.length))).fill(value));
        cell = undefined;
      }
      if (qualified === 'table:table-row' && row) {
        for (let i = 0; i < rowRepeat && rows.length < MAX_ROWS; i++) rows.push(row);
        row = undefined;
      }
    },
  });
  return { name, rows };
}

export async function officeSheet(read, format) {
  if (format === 'ODS') return openDocumentSheet(await read('content.xml'));
  const { name, part } = await excelSheet(read);
  const xml = await read(part ?? 'xl/worksheets/sheet1.xml');
  if (!xml) throw new Error('V souboru chybí první list.');
  const { rows, shared } = parseExcelCells(xml);
  if (shared.size) fillSharedStrings(await read('xl/sharedStrings.xml'), rows, shared);
  return { name: name ?? 'List 1', rows };
}

export function delimitedSheet(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let rowStarted = false;
  let fieldStarted = false;
  const append = char => {
    fieldStarted = true;
    if (row.length < MAX_COLUMNS && field.length < MAX_CELL_LENGTH) field += char;
  };
  const finishField = () => {
    if (row.length < MAX_COLUMNS) row.push(field);
    field = '';
    fieldStarted = false;
  };
  const finishRow = () => { finishField(); rows.push(row); row = []; rowStarted = false; };
  for (let i = 0; i < text.length && rows.length < MAX_ROWS; i++) {
    const char = text[i];
    rowStarted = true;
    if (char === '"' && quoted && text[i + 1] === '"') {
      append(char);
      i++;
    } else if (char === '"' && (quoted || !fieldStarted)) {
      quoted = !quoted;
      fieldStarted = true;
    } else if (!quoted && char === delimiter) {
      finishField();
    } else if (!quoted && (char === '\r' || char === '\n')) {
      if (char === '\r' && text[i + 1] === '\n') i++;
      finishRow();
    } else {
      append(char);
    }
  }
  if (rowStarted && rows.length < MAX_ROWS) finishRow();
  return { rows };
}
