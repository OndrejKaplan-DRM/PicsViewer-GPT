// Exercise actual ZIP indexing, image previews, transforms and collision-safe export.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { listLocation, openTarget, readSource } from '../src/main/library.js';
import { encodedFormats, exportBatch, exportImage, imagePreview } from '../src/main/media.js';
import { zipFixture } from './fixtures/document-fixtures.js';

async function temporary(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'picsviewer-media-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  return directory;
}

function image({ width = 300, height = 100 } = {}) {
  return sharp({ create: { width, height, channels: 4, background: '#ab1414e0' } });
}

function entry(directory, name) {
  const fullPath = path.join(directory, name);
  return { id: fullPath, name, path: fullPath, kind: 'image' };
}

function corruptLastChecksum(zip) {
  const marker = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  const position = zip.lastIndexOf(marker);
  zip[position + 16] ^= 0x7f;
  return zip;
}

test('browses natural order and stable ZIP folders, validates selected members and ignores unrelated files', async t => {
  const folder = await temporary(t);
  const one = await image({ width: 3, height: 2 }).png().toBuffer();
  const two = await image({ width: 6, height: 4 }).png().toBuffer();
  const archive = path.join(folder, 'obrázky.zip');
  await Promise.all([
    writeFile(path.join(folder, 'snímek10.PNG'), one),
    writeFile(path.join(folder, 'snímek2.png'), two),
    writeFile(path.join(folder, 'stroj.exe'), one),
    writeFile(archive, corruptLastChecksum(zipFixture({
      'Červen/obraz.png': one, 'Červen/Další/test.txt': 'ahoj',
      'Červen/skrytý.exe': one, 'Červen/chyba.png': two,
    }))),
  ]);
  const local = await listLocation({ path: folder });
  assert.deepEqual(local.entries.map(item => item.name), ['obrázky.zip', 'snímek2.png', 'snímek10.PNG']);
  const root = await openTarget(archive);
  const zipped = await listLocation(root.location);
  assert.deepEqual(zipped.parent, { path: folder });
  assert.deepEqual(zipped.entries.map(item => item.name), ['Červen']);
  const nested = await listLocation(zipped.entries[0].location);
  assert.deepEqual(nested.parent, root.location);
  assert.deepEqual(nested.entries.map(item => item.name), ['Další', 'chyba.png', 'obraz.png']);
  const [nestedFolder, bad, valid] = nested.entries;
  assert.deepEqual(await readSource(valid), one);
  const firstPreview = await imagePreview(valid);
  assert.deepEqual([firstPreview.info.width, firstPreview.info.height], [3, 2]);
  const doc = (await listLocation(nestedFolder.location)).entries[0];
  assert.equal((await readSource(doc)).toString(), 'ahoj');
  await assert.rejects(readSource(bad), /kontrolní součet/);
  assert.deepEqual(await openTarget(local.entries[1].path), { location: { path: folder }, selectedId: local.entries[1].id });
});

test('all encoders produce readable media and keep aspect ratio through crop, 90° rotation and one-axis resize', async t => {
  const folder = await temporary(t);
  const source = entry(folder, 'original.png');
  await image().png().toFile(source.path);
  for (const [format, { extension }] of Object.entries(encodedFormats)) {
    const output = await exportImage(source, path.join(folder, `výstup${extension}`), {
      format, crop: { x: 25, y: 1, width: 50, height: 60 }, rotate: 90, height: 25,
    });
    const preview = await imagePreview({ path: output.path });
    assert.deepEqual([output.width, output.height, preview.info.width, preview.info.height], [30, 25, 30, 25], format);
    assert.ok(preview.bytes.length > 10, format);
  }
  const icon = await exportImage(source, path.join(folder, 'velký.ico'), { format: 'ico' });
  assert.equal(icon.width, 256);
  assert.equal(icon.height, 85);
  const dib = path.join(folder, 'bitmapa.dib');
  const bitmap = await readFile(path.join(folder, 'výstup.bmp'));
  await writeFile(dib, bitmap.subarray(14));
  const dibPreview = await imagePreview({ path: dib });
  assert.deepEqual([dibPreview.info.width, dibPreview.info.height], [30, 25]);
});

test('preserves selected PNG bit depth and honors EXIF orientation before cropping', async t => {
  const folder = await temporary(t);
  const source = entry(folder, 'oriented.jpg');
  const rgb = Buffer.from([255, 0, 0, 0, 0, 255, 255, 0, 0, 0, 0, 255, 255, 0, 0, 0, 0, 255]);
  await sharp(rgb, { raw: { width: 2, height: 3, channels: 3 } })
    .withMetadata({ orientation: 6 }).jpeg({ chromaSubsampling: '4:4:4', quality: 100 }).toFile(source.path);
  const preview = await imagePreview(source);
  assert.deepEqual([preview.info.width, preview.info.height, preview.info.orientation], [3, 2, 6]);
  const crop = { x: 0, y: 0, width: 3, height: 1 };
  const truecolor = await exportImage(source, path.join(folder, '16bit.png'), { depth: 16, crop, keepMetadata: true });
  const meta = await sharp(truecolor.path).metadata();
  assert.equal(meta.bitsPerSample, 16);
  assert.equal(meta.orientation ?? 1, 1);
  const { data } = await sharp(truecolor.path).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] > 220 && data[2] < 30, 'first row comes from the red column in the source');
  const palette = await exportImage(source, path.join(folder, 'paleta.png'), { depth: 1 });
  const paletteMeta = await sharp(palette.path).metadata();
  assert.ok(paletteMeta.isPalette);
  assert.equal(paletteMeta.bitsPerSample, 1);
});

test('animates GIF and WebP in the viewer while keeping thumbnails and exports static', async t => {
  const folder = await temporary(t);
  const width = 8;
  const height = 4;
  const raw = Buffer.alloc(width * height * 8);
  for (let index = 0; index < raw.length; index += 4) {
    raw[index < raw.length / 2 ? index : index + 2] = 255;
    raw[index + 3] = 255;
  }
  for (const format of ['gif', 'webp']) {
    const source = entry(folder, `animace.${format}`);
    const bytes = await sharp(raw, { raw: { width, height: height * 2, channels: 4, pageHeight: height } })
      [format]({ delay: [100, 150] }).toBuffer();
    await writeFile(source.path, bytes);
    const preview = await imagePreview(source);
    assert.equal(preview.info.animated, true, format);
    assert.equal(preview.info.frames, 2, format);
    assert.equal(preview.info.previewHeight, height, format);
    const previewMeta = await sharp(preview.bytes).metadata();
    assert.equal(previewMeta.pages, 2, format);
    const renamed = entry(folder, `přejmenovaná.${format}`);
    await rename(source.path, renamed.path);
    const thumbnail = await imagePreview(renamed, { metadata: false });
    assert.equal(thumbnail.info.animated, false, format);
    const exported = await exportImage(renamed, path.join(folder, `kopie-${format}.webp`));
    await unlink(renamed.path);
    assert.equal((await sharp(await readFile(exported.path)).metadata()).pages ?? 1, 1, format);
  }
});

test('protects originals and occupied paths, makes unique batch filenames and isolates failed items', async t => {
  const folder = await temporary(t);
  const source = entry(folder, 'origin.png');
  const reserved = path.join(folder, 'origin.jpg');
  const bad = entry(folder, 'bad.png');
  await image().png().toFile(source.path);
  await writeFile(bad.path, 'corrupted');
  await writeFile(reserved, 'preserve');
  await assert.rejects(exportImage(source, source.path, { overwrite: true }), /nesmí přepsat zdroj/);
  await assert.rejects(exportImage(source, reserved), /už existuje/);
  const progress = [];
  const results = await exportBatch([source, bad, source], folder, { format: 'jpeg' }, event => progress.push(event));
  assert.deepEqual(results.map(item => item.ok), [true, false, true]);
  assert.deepEqual(results.filter(item => item.ok).map(item => path.basename(item.path)), ['origin (2).jpg', 'origin (3).jpg']);
  assert.deepEqual(progress.map(event => event.completed), [1, 2, 3]);
  assert.equal(await readFile(reserved, 'utf8'), 'preserve');
  assert.equal((await readdir(folder)).find(name => name.startsWith('.picsviewer-')), undefined);
});
