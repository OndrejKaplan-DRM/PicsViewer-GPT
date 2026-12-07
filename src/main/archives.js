// Index ZIP central directories and inflate only the member requested by the viewer.
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import yauzl from 'yauzl';
import { fileKind } from './formats.js';

const limits = Object.freeze({ archives: 3, entries: 100_000, memberBytes: 128 * 1024 * 1024 });
const indexes = new Map();

function openArchive(archivePath) {
  return new Promise((resolve, reject) => {
    yauzl.open(archivePath, { lazyEntries: true, autoClose: false, strictFileNames: true }, (error, zip) => {
      if (error) reject(error);
      else resolve(zip);
    });
  });
}

function isFolder(record) {
  return record.fileName.endsWith('/') || Boolean(record.externalFileAttributes & 0x10) ||
    ((record.externalFileAttributes >>> 16) & 0o170000) === 0o040000;
}

function isSymbolicLink(record) {
  const unixMode = record.externalFileAttributes >>> 16;
  return (unixMode & 0o170000) === 0o120000;
}

export function archiveFolderName(folder = '') {
  if (typeof folder !== 'string' || folder.length > 10_000) throw new Error('Neplatná cesta v archivu.');
  if (!folder) return '';
  const trimmed = folder.replace(/\/$/, '');
  if (/^[A-Za-z]:|[\\\0]/.test(trimmed) || trimmed.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('Neplatná cesta v archivu.');
  }
  return trimmed;
}

function usableRecord(record) {
  const member = record.fileName;
  if (!member || isSymbolicLink(record)) return false;
  try {
    archiveFolderName(member);
  } catch {
    return false;
  }
  if (isFolder(record)) return true;
  const kind = fileKind(member);
  return kind === 'image' || kind === 'document';
}

function readDirectory(archivePath) {
  return new Promise((resolve, reject) => {
    openArchive(archivePath).then(zip => {
      if (zip.entryCount > limits.entries) {
        zip.close();
        reject(new Error('ZIP má příliš mnoho položek.'));
        return;
      }
      const records = [];
      zip.once('error', error => {
        zip.close();
        reject(error);
      });
      zip.once('end', () => {
        zip.close();
        resolve(records);
      });
      zip.on('entry', record => {
        if (usableRecord(record)) records.push(record);
        zip.readEntry();
      });
      zip.readEntry();
    }).catch(reject);
  });
}

async function getIndex(archivePath) {
  const details = await stat(archivePath);
  if (!details.isFile()) throw new Error('ZIP není běžný soubor.');
  const signature = `${details.dev}:${details.ino}:${details.size}:${details.mtimeMs}:${details.ctimeMs}`;
  const cached = indexes.get(archivePath);
  indexes.delete(archivePath);
  if (cached?.signature === signature) {
    indexes.set(archivePath, cached);
    return cached.promise;
  }
  const promise = readDirectory(archivePath).catch(error => {
    if (indexes.get(archivePath)?.promise === promise) indexes.delete(archivePath);
    throw error;
  });
  indexes.set(archivePath, { signature, promise });
  if (indexes.size > limits.archives) indexes.delete(indexes.keys().next().value);
  return promise;
}

function archiveLocation(archivePath, folder) {
  return { path: archivePath, archive: true, folder };
}

function dosAttributes(record) {
  const flags = record.externalFileAttributes & 0xff;
  const attributes = [];
  if (flags & 1) attributes.push('Jen pro čtení');
  if (flags & 2) attributes.push('Skrytý');
  if (flags & 4) attributes.push('Systémový');
  if (flags & 32) attributes.push('Archivní');
  if (record.isEncrypted()) attributes.push('Šifrovaný');
  return attributes;
}

export async function listArchive(archivePath, folder) {
  const records = await getIndex(archivePath);
  const folders = new Map();
  const files = [];
  const prefix = folder ? `${folder}/` : '';
  let found = !folder;
  for (const record of records) {
    const memberName = isFolder(record) && !record.fileName.endsWith('/') ? `${record.fileName}/` : record.fileName;
    if (!memberName.startsWith(prefix)) continue;
    found = true;
    const relative = memberName.slice(prefix.length);
    if (!relative) continue;
    const slash = relative.indexOf('/');
    if (slash !== -1) {
      const name = relative.slice(0, slash);
      const member = `${prefix}${name}`;
      folders.set(name, { id: JSON.stringify([archivePath, member]), name, kind: 'folder',
        path: archivePath, member, location: archiveLocation(archivePath, member) });
      continue;
    }
    const offset = record.relativeOffsetOfLocalHeader;
    files.push({ id: JSON.stringify([archivePath, record.fileName, offset]), name: relative,
      kind: fileKind(relative), path: archivePath, member: record.fileName, archiveOffset: offset,
      size: record.uncompressedSize, compressedSize: record.compressedSize,
      modified: record.getLastModDate().toISOString(), attributes: dosAttributes(record) });
  }
  if (!found) throw new Error('Složka v archivu už neexistuje.');
  const previous = folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '';
  return {
    location: archiveLocation(archivePath, folder),
    parent: folder ? archiveLocation(archivePath, previous) : { path: path.dirname(archivePath) },
    entries: [...folders.values(), ...files],
  };
}

function readStream(zip, record) {
  return new Promise((resolve, reject) => {
    zip.openReadStream(record, (error, stream) => {
      if (error) reject(error);
      else resolve(stream);
    });
  });
}

export async function readArchiveMember(entry, maxBytes = limits.memberBytes) {
  const records = await getIndex(entry.path);
  const record = records.find(candidate => candidate.fileName === entry.member && (
    entry.archiveOffset === undefined || candidate.relativeOffsetOfLocalHeader === entry.archiveOffset
  ));
  if (!record || isFolder(record)) throw new Error('Soubor v ZIPu už neexistuje.');
  if (record.isEncrypted()) throw new Error('Náhled šifrovaných položek ZIP není k dispozici.');
  if (record.uncompressedSize > Math.min(limits.memberBytes, maxBytes)) {
    throw new Error('Položka v ZIPu je příliš velká.');
  }
  const zip = await openArchive(entry.path);
  try {
    const result = Buffer.allocUnsafe(record.uncompressedSize);
    const stream = await readStream(zip, record);
    let position = 0;
    let checksum = 0;
    for await (const chunk of stream) {
      if (position + chunk.length > result.length) throw new Error('Položka překračuje deklarovanou velikost.');
      checksum = crc32(chunk, checksum);
      chunk.copy(result, position);
      position += chunk.length;
    }
    if (position !== result.length || checksum !== record.crc32) {
      throw new Error('Nesouhlasí kontrolní součet položky ZIP.');
    }
    return result;
  } finally {
    zip.close();
  }
}
