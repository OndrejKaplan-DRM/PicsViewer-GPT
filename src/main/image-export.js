// Export and batch-convert to a sibling temporary file before publishing each result.
import { constants } from 'node:fs';
import { copyFile, link, lstat, open, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { encodedFormats } from './formats.js';
import { imageTransform } from './image-transform.js';
import { pictureSource } from './image-source.js';
import { rasterJob } from './raster-bridge.js';

const linkUnavailable = new Set(['EPERM', 'ENOSYS', 'EXDEV', 'ENOTSUP', 'EOPNOTSUPP']);

function absolutePath(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.includes('\0')) {
    throw new Error('Zadejte úplnou výstupní cestu.');
  }
  return path.resolve(value);
}

function outputCodec(outputPath, options) {
  const extension = path.extname(outputPath).toLowerCase();
  const format = options.format ?? Object.keys(encodedFormats).find(codec => encodedFormats[codec].extensions.includes(extension));
  if (!Object.hasOwn(encodedFormats, format) || !encodedFormats[format].extensions.includes(extension)) {
    throw new Error('Přípona výstupního souboru neodpovídá zvolenému formátu.');
  }
  return format;
}

async function rejectSourceOverwrite(sourcePath, outputPath) {
  const normalized = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
  if (normalized(sourcePath) === normalized(outputPath)) throw new Error('Výstup nesmí přepsat zdrojový soubor.');
  try {
    const [source, target] = await Promise.all([stat(sourcePath), lstat(outputPath)]);
    if (target.isSymbolicLink() || (source.ino && source.ino === target.ino && source.dev === target.dev)) {
      throw new Error('Výstup nesmí přepsat zdrojový soubor ani symbolický odkaz.');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function duplicatePath(outputPath, suffix) {
  if (suffix === 1) return outputPath;
  const { dir, name, ext } = path.parse(outputPath);
  return path.join(dir, `${name} (${suffix})${ext}`);
}

async function linkOrCopy(temp, outputPath) {
  try {
    await link(temp, outputPath);
  } catch (error) {
    if (!linkUnavailable.has(error.code)) throw error;
    await copyFile(temp, outputPath, constants.COPYFILE_EXCL);
  }
}

async function publish(temp, outputPath, { overwrite, renameCollisions }) {
  if (overwrite) {
    await rename(temp, outputPath);
    return outputPath;
  }
  const attempts = renameCollisions ? 10_000 : 1;
  for (let suffix = 1; suffix <= attempts; suffix += 1) {
    const candidate = duplicatePath(outputPath, suffix);
    try {
      await linkOrCopy(temp, candidate);
      return candidate;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!renameCollisions) throw new Error('Výstupní soubor už existuje.', { cause: error });
    }
  }
  throw new Error('Pro výstup se nenašlo volné jméno.');
}

async function saveImage(entry, outputPath, options, renameCollisions) {
  const requested = absolutePath(outputPath);
  const format = outputCodec(requested, options);
  if (!renameCollisions) await rejectSourceOverwrite(entry.path, requested);
  const picture = await pictureSource(entry, {}, true);
  const pipeline = imageTransform(picture, format, options);
  const temp = path.join(path.dirname(requested), `.picsviewer-${randomUUID()}.tmp`);
  const file = await open(temp, 'wx', 0o666);
  try {
    await file.close();
    const { width, height } = await pipeline.toFile(temp);
    const extraEncoder = encodedFormats[format].alternate;
    if (extraEncoder) {
      const output = await rasterJob({ operation: 'encode', source: temp, format: extraEncoder, options });
      await writeFile(temp, output.bytes);
    }
    const size = (await stat(temp)).size;
    const savedPath = await publish(temp, requested, { overwrite: options.overwrite === true && !renameCollisions, renameCollisions });
    return { path: savedPath, size, format, width, height };
  } finally {
    await rm(temp, { force: true });
  }
}

export function exportImage(entry, outputPath, options = {}) {
  return saveImage(entry, outputPath, options, false);
}

function batchBaseName(entry) {
  const original = path.basename(entry.member ?? entry.path);
  const name = (path.parse(original).name || 'obrazek').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '');
  return name || 'obrazek';
}

export async function exportBatch(entries, directory, options = {}, onProgress) {
  if (!Array.isArray(entries) || !entries.length) throw new Error('Vyberte obrázky pro dávkový převod.');
  const folder = absolutePath(directory);
  if (!(await stat(folder)).isDirectory()) throw new Error('Vyberte výstupní složku.');
  const { format } = options;
  if (!Object.hasOwn(encodedFormats, format)) throw new Error('Zvolte výstupní formát.');
  const extension = encodedFormats[format].extension;
  const results = [];
  for (const entry of entries) {
    const item = { id: entry.id, name: entry.name };
    let result;
    try {
      const outputPath = path.join(folder, `${batchBaseName(entry)}${extension}`);
      const output = await saveImage(entry, outputPath, options, true);
      result = { ...item, ok: true, ...output };
    } catch (error) {
      result = { ...item, ok: false, error: error.message };
    }
    results.push(result);
    onProgress?.({ completed: results.length, total: entries.length, result });
  }
  return results;
}
