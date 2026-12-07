// Exercise actual preview rendering, OOXML page selection and archive inputs.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { documentPreview } from '../src/main/documents.js';
import { listLocation } from '../src/main/library.js';
import { delimitedSheet, officeSheet } from '../src/main/documents/office-sheet.js';
import { officeText } from '../src/main/documents/office-text.js';
import { parseXml } from '../src/main/documents/package-reader.js';
import { pdfFixture, zipFixture } from './fixtures/document-fixtures.js';

const WORD = {
  'word/document.xml': '<w:document xmlns:w="urn:word"><w:body><w:p><w:r><w:t>První strana</w:t>'
    + '<w:br w:type="page"/><w:t>Druhá strana</w:t></w:r></w:p></w:body></w:document>',
  'docProps/core.xml': '<root xmlns:dc="urn:dc"><dc:title>Dokument</dc:title><dc:creator>Ondřej</dc:creator></root>',
};
const SHEET = {
  'xl/workbook.xml': '<workbook xmlns:r="urn:rel"><sheets><sheet name="Skrytý" r:id="hidden" state="hidden"/>'
    + '<sheet name="Přehled" r:id="visible"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="visible" Target="worksheets/sheet7.xml"/></Relationships>',
  'xl/worksheets/sheet7.xml': '<worksheet><sheetData><row r="2"><c r="B2" t="s"><v>1</v></c>'
    + '<c r="C2" t="inlineStr"><is><t>Buňka</t></is></c><c r="D2"><v>21</v></c></row></sheetData></worksheet>',
  'xl/sharedStrings.xml': '<sst><si><t>Jiný text</t></si><si><r><t>Žlu</t></r><r><t>ťoučký</t></r></si></sst>',
};
const PRESENTATION = {
  'ppt/presentation.xml': '<p:presentation xmlns:p="urn:ppt" xmlns:r="urn:rel"><p:sldIdLst>'
    + '<p:sldId id="1" r:id="chosen"/><p:sldId id="2" r:id="other"/></p:sldIdLst></p:presentation>',
  'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="chosen" Target="slides/slide2.xml"/></Relationships>',
  'ppt/slides/slide2.xml': '<p:sld xmlns:p="urn:ppt" xmlns:a="urn:a"><a:p><a:r><a:t>Druhý soubor</a:t></a:r></a:p></p:sld>',
};
const ODS_CONTENT = '<office:document-content xmlns:office="urn:office" xmlns:table="urn:table" xmlns:text="urn:text">'
  + '<office:body><table:table table:name="Tabulka"><table:table-row table:number-rows-repeated="2">'
  + '<table:table-cell table:number-columns-repeated="2"><text:p>Údaj</text:p></table:table-cell>'
  + '</table:table-row></table:table></office:body></office:document-content>';

async function scratch(operation) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'picsviewer-documents-'));
  try { await operation(folder); } finally { await rm(folder, { recursive: true, force: true }); }
}

function file(folder, name, bytes) {
  const target = path.join(folder, name);
  return writeFile(target, bytes).then(() => ({ path: target, name, kind: 'document' }));
}

async function assertInk(bytes, x, y) {
  const image = await loadImage(Buffer.from(bytes));
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const pixel = context.getImageData(x, y, 1, 1).data;
  assert.ok(pixel[0] < 180 && pixel[1] < 180 && pixel[3] === 255, `Pixel ${x}, ${y}: ${pixel}`);
}

test('PDF renders the first page at the expected scale and exposes author and pages', async () => {
  await scratch(async folder => {
    const entry = await file(folder, 'náhled.pdf', pdfFixture());
    const preview = await documentPreview(entry, { maxDimension: 600 });
    assert.deepEqual([preview.mime, preview.info.width, preview.info.height], ['image/png', 400, 600]);
    assert.equal(preview.info.metadata.Autor, 'Test author');
    assert.equal(preview.info.pages, 1);
    await assertInk(preview.bytes, 50, 540);
  });
});

test('Office text selects the first document page and honors PowerPoint slide relationships', async () => {
  const readFrom = parts => async name => parts[name] ?? '';
  assert.deepEqual((await officeText(readFrom(WORD), 'DOCX')).paragraphs.map(p => p.text), ['První strana']);
  assert.equal((await officeText(readFrom(PRESENTATION), 'PPTX')).paragraphs[0].text, 'Druhý soubor');
  await scratch(async folder => {
    const zip = await file(folder, 'dokumenty.zip', zipFixture({ 'složka/dopis.docx': zipFixture(WORD) }));
    const listing = await listLocation({ path: zip.path, archive: true, folder: 'složka' });
    const preview = await documentPreview(listing.entries[0], { maxDimension: 500 });
    assert.equal(preview.info.metadata.Autor, 'Ondřej');
    assert.equal(preview.info.format, 'DOCX');
    assert.equal(preview.info.height, 500);
    assert.ok(preview.bytes.byteLength > 1_000);
  });
});

test('Word previews an embedded image through its local package relationship', async () => {
  await scratch(async folder => {
    const photo = createCanvas(70, 50);
    const paint = photo.getContext('2d');
    paint.fillStyle = '#123456';
    paint.fillRect(0, 0, 70, 50);
    const entry = await file(folder, 'Obrázek.docx', zipFixture({
      'word/document.xml': '<w:document xmlns:w="urn:word" xmlns:a="urn:a" xmlns:r="urn:rel"><w:body>'
        + '<w:p><w:r><w:drawing><a:blip r:embed="photo"/></w:drawing></w:r></w:p></w:body></w:document>',
      'word/_rels/document.xml.rels': '<Relationships><Relationship Id="photo" Target="media/photo.png"/></Relationships>',
      'word/media/photo.png': await photo.encode('png'),
    }));
    const preview = await documentPreview(entry, { maxSize: 1128 });
    await assertInk(preview.bytes, 90, 90);
  });
});

test('Excel and OpenDocument preserve visible sheets, sparse cells and repeated cells', async () => {
  const read = async name => SHEET[name] ?? '';
  const excel = await officeSheet(read, 'XLSX');
  assert.equal(excel.name, 'Přehled');
  assert.equal(excel.rows[0], undefined);
  assert.deepEqual(excel.rows[1].slice(1), ['Žluťoučký', 'Buňka', '21']);
  const ods = await officeSheet(async () => ODS_CONTENT, 'ODS');
  assert.deepEqual(ods, { name: 'Tabulka', rows: [['Údaj', 'Údaj'], ['Údaj', 'Údaj']] });
  await scratch(async folder => {
    const entry = await file(folder, 'přehled.xlsx', zipFixture(SHEET));
    const preview = await documentPreview(entry, { maxDimension: 500 });
    assert.equal(preview.info.width, 500);
    assert.equal(preview.info.metadata.List, 'Přehled');
    assert.ok(preview.bytes.byteLength > 2_000);
  });
});

test('CSV supports separators and line breaks in quoted fields and XML declarations cannot expand entities', () => {
  assert.deepEqual(delimitedSheet('Sloupec;Citace\r\n1;"text; a\ndalší ""uvozovka"""\r\n', ';').rows,
    [['Sloupec', 'Citace'], ['1', 'text; a\ndalší "uvozovka"']]);
  assert.throws(() => parseXml('<!DOCTYPE root [<!ENTITY x "word">]><root>&x;</root>', {}), /deklaraci XML/);
});
