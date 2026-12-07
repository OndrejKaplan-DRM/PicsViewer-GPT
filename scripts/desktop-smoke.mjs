// Test skutečného okna, procesů Electronu a přenosné konfigurace.
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import sharp from 'sharp';
import { makeDesktopFixtures } from './desktop-fixtures.mjs';
import { documentPreview } from '../src/main/documents.js';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'PicsViewer test '));
const collection = await makeDesktopFixtures(temp);
const packed = process.env.PICSVIEWER_EXECUTABLE ? path.resolve(process.env.PICSVIEWER_EXECUTABLE) : undefined;
const dataDirectory = packed ? path.join(path.dirname(packed), 'data') : path.join(temp, 'app-data');
const launchEnv = { ...process.env };
if (packed) delete launchEnv.PICSVIEWER_DATA_DIR;
else launchEnv.PICSVIEWER_DATA_DIR = dataDirectory;
const thumb = '#preview-image';
const row = (page, name) => page.locator('#file-list [role=option]').filter({ hasText: name, visible: true });
const dimensions = (page) => page.$eval(thumb, (image) => [image.naturalWidth, image.naturalHeight]);

async function start(target) {
  const args = [...(packed ? [] : [appRoot]), ...(target ? [target] : [])];
  if (process.platform === 'linux' && process.env.PICSVIEWER_TEST_NO_SANDBOX === '1') args.unshift('--no-sandbox');
  const application = await electron.launch({
    executablePath: packed || process.env.PICSVIEWER_ELECTRON_RUNTIME,
    args,
    env: launchEnv,
    timeout: 30000,
  });
  const page = await application.firstWindow();
  page.on('pageerror', (error) => console.error(error));
  return { application, page };
}

async function selectPreview(page, name, size) {
  await row(page, name).click();
  await page.waitForFunction(([selector, width, height]) => {
    const image = document.querySelector(selector);
    return image?.naturalWidth === width && image?.naturalHeight === height && !image.parentElement.hidden;
  }, [thumb, ...size]);
}

async function openPath(page, target) {
  const box = page.locator('#path-input');
  await box.fill(target);
  await box.press('Enter');
}

async function indexAndKeyboard(page) {
  await page.locator('#file-list [role=option]').first().waitFor();
  const labels = await page.locator('#file-list [role=option]').allTextContents();
  assert.ok(labels[0].includes('fotka1.png') && labels[1].includes('fotka2.jpg') && labels[2].includes('fotka10.png'));
  await selectPreview(page, 'fotka1.png', [640, 400]);
  assert.match(await page.locator('#metadata').innerText(), /640\D+400/);
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(() => document.querySelector('#preview-title').textContent.includes('fotka2.jpg'));
  await page.keyboard.press('Home');
  await page.waitForFunction(() => document.querySelector('#preview-title').textContent.includes('fotka1.png'));
  await page.waitForFunction(() => !document.querySelector('#zoom-toggle').disabled);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => document.querySelector('#preview-zoom').textContent.includes('100'));
  await page.keyboard.press('Control+d');
  await page.waitForFunction(async () => (await window.pics.settings()).favorites.length === 1);
  await page.keyboard.press('PageDown');
  await page.waitForFunction(() => document.querySelector('#preview-title').textContent === 'snímky.zip');
  await page.keyboard.press('PageUp');
  await page.waitForFunction(() => document.querySelector('#preview-title').textContent === 'fotka1.png');
  await page.keyboard.press('End');
  await page.waitForFunction(() => document.querySelector('#preview-title').textContent === 'snímky.zip');
  await page.locator('#view-menu').click();
  await page.locator('#view-mode').click();
  await page.waitForFunction(() => [...document.querySelectorAll('#file-list .tile img')].some((image) => image.naturalWidth > 0));
  await page.locator('#view-menu').click();
  await page.locator('#view-mode').click();
  assert.equal(await page.locator('#file-list .tile').count(), 0);
}

async function documentsAndArchive(page) {
  await row(page, 'portfolio.pdf').click();
  await page.waitForFunction(() => {
    const img = document.querySelector('#preview-image');
    return !img.parentElement.hidden && img.naturalHeight > img.naturalWidth;
  });
  assert.match(await page.locator('#metadata').innerText(), /PDF/);
  await row(page, 'snímky.zip').dblclick();
  await row(page, 'vnitřní').dblclick();
  await selectPreview(page, 'foto.png', [640, 400]);
  await page.locator('#parent-folder').click();
  await row(page, 'vnitřní').waitFor();
  await page.locator('#parent-folder').click();
  await row(page, 'portfolio.pdf').waitFor();
}

async function editsAndBatch(page, application) {
  const destination = path.join(temp, 'kopie.png');
  await application.evaluate(({ dialog }, output) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: output });
  }, destination);
  await selectPreview(page, 'fotka1.png', [640, 400]);
  await page.locator('#edit-image').click();
  const edit = page.locator('#edit-dialog');
  await edit.locator('[name=cropEnabled]').check();
  await edit.locator('[name=cropX]').fill('5');
  await edit.locator('[name=cropY]').fill('5');
  await edit.locator('[name=cropWidth]').fill('250');
  await edit.locator('[name=cropHeight]').fill('150');
  await edit.locator('[name=width]').fill('125');
  await edit.locator('.operation-action').click();
  await edit.waitFor({ state: 'hidden' });
  const result = await sharp(destination).metadata();
  assert.deepEqual([result.width, result.height], [125, 75]);
  assert.deepEqual(await dimensions(page), [640, 400]);

  const output = path.join(temp, 'konverze');
  await fs.mkdir(output);
  await application.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] });
  }, output);
  await row(page, 'fotka2.jpg').click({ modifiers: ['Control'] });
  await page.locator('#convert-batch').click();
  const batch = page.locator('#batch-dialog');
  await batch.locator('[name=format]').selectOption('webp');
  await batch.locator('.operation-action').click();
  await batch.getByText(/Uloženo 2 z 2/).waitFor();
  await page.waitForFunction(() => !document.querySelector('#batch-dialog .operation-action')?.disabled);
  const names = await fs.readdir(output);
  assert.deepEqual(names, ['fotka1.webp', 'fotka2.webp']);
  if (await batch.isVisible()) await page.keyboard.press('Escape');
}

async function printAndSettings(page, application) {
  await selectPreview(page, 'fotka1.png', [640, 400]);
  await application.evaluate(({ app }) => {
    app.picsPrinted = new Promise((resolve) => {
      app.once('web-contents-created', (_event, contents) => {
        // Use the real Chromium print renderer without bringing up the system printer dialog in CI.
        contents.print = (options, callback) => {
          void contents.printToPDF(options).then((result) => {
            resolve(result.toString('base64'));
            callback(true);
          }).catch((error) => {
            resolve(null);
            callback(false, error.message);
          });
        };
      });
    });
  });
  await page.locator('#print-file').click();
  const print = page.locator('#print-dialog');
  await print.locator('.operation-action').click();
  await print.waitFor({ state: 'hidden' });
  const printed = await application.evaluate(({ app }) => app.picsPrinted);
  assert.ok(printed);
  const printedFile = path.join(temp, 'tisk.pdf');
  await fs.writeFile(printedFile, Buffer.from(printed, 'base64'));
  const printedPage = await documentPreview({ kind: 'document', path: printedFile, name: 'tisk.pdf' }, { maxSize: 400 });
  const { width, height, pages } = printedPage.info;
  assert.equal(pages, 1);
  const center = await sharp(printedPage.bytes).extract({
    left: Math.floor(width / 2), top: Math.floor(height / 2), width: 1, height: 1,
  }).removeAlpha().raw().toBuffer();
  assert.ok(center[2] > center[0] + 30, `Střed tiskové stránky má být modrý, je ${[...center]}.`);
  await page.keyboard.press('F10');
  const settings = page.locator('#settings-dialog');
  await settings.locator('[name=pageStep]').fill('12');
  await settings.locator('[name=background]').selectOption('checker');
  await settings.locator('.operation-action').click();
  await settings.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('#preview-stage').dataset.background === 'checker');
  await page.keyboard.press('Control+2');
  await page.waitForFunction(async () => (await window.pics.settings()).showInspector === false);
}

let active;
try {
  active = await start(path.join(collection, 'fotka1.png'));
  const { application, page } = active;
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await indexAndKeyboard(page);
  await documentsAndArchive(page);
  await editsAndBatch(page, application);
  await printAndSettings(page, application);
  assert.deepEqual(errors, []);
  await application.close();
  active = null;

  const saved = JSON.parse(await fs.readFile(path.join(dataDirectory, 'settings.json'), 'utf8'));
  assert.equal(saved.pageStep, 12);
  assert.equal(saved.background, 'checker');
  assert.equal(saved.showInspector, false);
  assert.equal(saved.favorites[0].location.path, collection);
  assert.ok(saved.window?.bounds.width >= 700);
  active = await start();
  const restored = active.page;
  await row(restored, 'fotka1.png').waitFor();
  await restored.waitForFunction(() => document.querySelector('#preview-stage').dataset.background === 'checker');
  await openPath(restored, path.join(collection, 'fotka2.jpg'));
  await restored.waitForFunction(() => document.querySelector('#preview-title').textContent.includes('fotka2.jpg'));
  if (process.env.PICSVIEWER_SMOKE_SCREENSHOT) await restored.screenshot({ path: process.env.PICSVIEWER_SMOKE_SCREENSHOT });
  console.log('Desktop: otevření a klávesy, údaje, PDF, ZIP, ořez, dávka, tisk do PDF a obnova nastavení prošly.');
} finally {
  await active?.application.close();
  await fs.rm(temp, { recursive: true, force: true, maxRetries: 3 });
}
