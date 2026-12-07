// Read selected XML parts from Office ZIP packages without extracting their files.
import path from 'node:path';
import yauzl from 'yauzl';
import { SaxesParser } from 'saxes';

const MAX_MEMBER_BYTES = 16 * 1024 * 1024;
const MAX_ENTRIES = 24_000;

async function openZip(source) {
  const open = typeof source === 'string'
    ? callback => yauzl.open(source, { lazyEntries: true, autoClose: false }, callback)
    : callback => yauzl.fromBuffer(source, { lazyEntries: true, autoClose: false }, callback);
  return new Promise((resolve, reject) => open((error, zip) => error ? reject(error) : resolve(zip)));
}

function indexZip(zip) {
  if (zip.entryCount > MAX_ENTRIES) throw new Error('Dokument má příliš mnoho položek.');
  return new Promise((resolve, reject) => {
    const entries = new Map();
    const onError = error => reject(error);
    zip.once('error', onError);
    zip.on('entry', entry => {
      if (!entries.has(entry.fileName)) entries.set(entry.fileName, entry);
      zip.readEntry();
    });
    zip.once('end', () => {
      zip.removeListener('error', onError);
      resolve(entries);
    });
    zip.readEntry();
  });
}

async function readEntry(zip, entry, binary) {
  if (!entry) return binary ? undefined : '';
  if (entry.uncompressedSize > MAX_MEMBER_BYTES) throw new Error('Část dokumentu je příliš velká pro náhled.');
  const stream = await new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, value) => error ? reject(error) : resolve(value));
  });
  const chunks = [];
  let length = 0;
  for await (const chunk of stream) {
    length += chunk.length;
    if (length > MAX_MEMBER_BYTES) throw new Error('Část dokumentu je příliš velká pro náhled.');
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks, length);
  if (binary) return bytes;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.toString('utf16le', 2);
  if (bytes[0] === 0xfe && bytes[1] === 0xff && length % 2 === 0) {
    return bytes.swap16().toString('utf16le', 2);
  }
  return bytes.toString('utf8');
}

export async function withPackage(source, operation) {
  const zip = await openZip(source);
  try {
    const entries = await indexZip(zip);
    return await operation((name, binary = false) => readEntry(zip, entries.get(name), binary));
  } finally {
    zip.close();
  }
}

export function localName(qualified) {
  return qualified.split(':').at(-1);
}

export function attribute(attributes, qualified) {
  return attributes[qualified] ?? Object.entries(attributes).find(([name]) => localName(name) === qualified)?.[1];
}

export function parseXml(xml, handlers) {
  if (!xml) return;
  const parser = new SaxesParser();
  parser.on('doctype', () => { throw new Error('Dokument obsahuje nepovolenou deklaraci XML.'); });
  parser.on('opentag', ({ name, attributes }) => handlers.open?.(localName(name), attributes, name));
  parser.on('closetag', ({ name }) => handlers.close?.(localName(name), name));
  parser.on('text', value => handlers.text?.(value));
  parser.on('cdata', value => handlers.text?.(value));
  parser.write(xml).close();
}

export async function relatedParts(read, part) {
  const supplied = new Map();
  const folder = path.posix.dirname(part);
  const rels = path.posix.join(folder, '_rels', `${path.posix.basename(part)}.rels`);
  parseXml(await read(rels), {
    open(name, attrs) {
      if (name !== 'Relationship' || attrs.TargetMode?.toLowerCase() === 'external') return;
      if (!attrs.Id || !attrs.Target || /[:\\]/.test(attrs.Target)) return;
      const target = attrs.Target.startsWith('/') ? attrs.Target.slice(1) : path.posix.join(folder, attrs.Target);
      const normalized = path.posix.normalize(target);
      if (!normalized.startsWith(`${part.split('/')[0]}/`)) return;
      supplied.set(attrs.Id, normalized);
    },
  });
  return supplied;
}

const LABELS = {
  title: 'Název', subject: 'Předmět', creator: 'Autor', description: 'Popis', keywords: 'Klíčová slova',
  initialCreator: 'První autor', 'initial-creator': 'První autor', creationDate: 'Vytvořeno',
  'creation-date': 'Vytvořeno', created: 'Vytvořeno', modified: 'Změněno', date: 'Změněno',
  lastModifiedBy: 'Naposledy upravil(a)', revision: 'Revize', generator: 'Vytvořeno v aplikaci',
};

export async function packageMetadata(read, isOpenDocument) {
  const metadata = {};
  let active;
  let text;
  const xml = await read(isOpenDocument ? 'meta.xml' : 'docProps/core.xml');
  parseXml(xml, {
    open(name) {
      if (Object.hasOwn(LABELS, name)) {
        active = name;
        text = '';
      }
    },
    text(value) { if (active && text.length < 512) text += value.slice(0, 512 - text.length); },
    close(name) {
      if (name !== active) return;
      if (text.trim()) metadata[LABELS[active]] = text.trim();
      active = undefined;
    },
  });
  return metadata;
}
