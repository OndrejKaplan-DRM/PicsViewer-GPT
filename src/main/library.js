// Build file-browser records and resolve local or in-archive sources.
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { archiveFolderName, listArchive, readArchiveMember } from './archives.js';
import { fileKind } from './formats.js';

export { encodedFormats, fileKind, supportedExtensions } from './formats.js';

const names = new Intl.Collator('cs', { numeric: true, sensitivity: 'base' });
const MAX_FILE_BYTES = 512 * 1024 * 1024;
const STAT_BATCH = 96;

function absolutePath(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.includes('\0')) {
    throw new Error('Zadejte úplnou cestu k souboru nebo složce.');
  }
  return path.resolve(value);
}

function diskAttributes(name, details, link) {
  const attributes = [];
  if (name.startsWith('.')) attributes.push('Skrytý názvem');
  if (!(details.mode & 0o222)) attributes.push('Jen pro čtení');
  if (link) attributes.push('Symbolický odkaz');
  return attributes;
}

async function diskRecord(directory, record) {
  const fullPath = path.join(directory, record.name);
  const link = record.isSymbolicLink();
  let details;
  try {
    details = await stat(fullPath);
  } catch {
    return undefined;
  }
  const kind = details.isDirectory() ? 'folder' : details.isFile() && fileKind(record.name);
  if (!kind) return undefined;
  const entry = { id: fullPath, name: record.name, kind, path: fullPath, modified: details.mtime.toISOString(),
    attributes: diskAttributes(record.name, details, link) };
  if (kind === 'folder') entry.location = { path: fullPath };
  else entry.size = details.size;
  if (kind === 'archive') entry.location = { path: fullPath, archive: true, folder: '' };
  return entry;
}

async function listDirectory(directory) {
  const dirents = await readdir(directory, { withFileTypes: true });
  const candidates = dirents.filter(record => record.isDirectory() || record.isSymbolicLink() || (
    record.isFile() && fileKind(record.name)
  ));
  const entries = [];
  for (let start = 0; start < candidates.length; start += STAT_BATCH) {
    const batch = await Promise.all(candidates.slice(start, start + STAT_BATCH).map(record => diskRecord(directory, record)));
    entries.push(...batch.filter(Boolean));
  }
  const parentPath = path.dirname(directory);
  return { location: { path: directory }, parent: parentPath === directory ? null : { path: parentPath }, entries };
}

function naturalOrder(left, right) {
  return Number(right.kind === 'folder') - Number(left.kind === 'folder') || (
    names.compare(left.name, right.name) || names.compare(left.id, right.id)
  );
}

export async function listLocation(location) {
  const fullPath = absolutePath(location?.path);
  const listing = location.archive
    ? await listArchive(fullPath, archiveFolderName(location.folder))
    : await listDirectory(fullPath);
  listing.entries.sort(naturalOrder);
  return listing;
}

export async function openTarget(target) {
  const fullPath = absolutePath(target);
  const details = await stat(fullPath);
  if (details.isDirectory()) return { location: { path: fullPath } };
  const kind = details.isFile() && fileKind(fullPath);
  if (!kind) throw new Error('Tento typ souboru není podporovaný.');
  if (kind === 'archive') return { location: { path: fullPath, archive: true, folder: '' } };
  return { location: { path: path.dirname(fullPath) }, selectedId: fullPath };
}

export async function readSource(entry, maxBytes = MAX_FILE_BYTES) {
  const fullPath = absolutePath(entry?.path);
  const kind = fileKind(entry.member ?? fullPath);
  if (kind !== 'image' && kind !== 'document') throw new Error('Tento typ souboru není podporovaný.');
  if (typeof entry.member === 'string') {
    if (fileKind(fullPath) !== 'archive') throw new Error('Tento soubor není ZIP.');
    archiveFolderName(entry.member);
    return readArchiveMember({ ...entry, path: fullPath }, maxBytes);
  }
  const details = await stat(fullPath);
  if (!details.isFile()) throw new Error('Zdroj není běžný soubor.');
  if (details.size > maxBytes) throw new Error('Soubor je pro tuto operaci příliš velký.');
  return fullPath;
}
