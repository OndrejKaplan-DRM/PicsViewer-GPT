// Sestavení tiskové stránky v odděleném lokálním okně.
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BrowserWindow } from 'electron';

const suffixes = new Map([
  ['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/webp', 'webp'],
  ['image/gif', 'gif'], ['image/bmp', 'bmp'], ['image/avif', 'avif'],
]);

const printPage = `<!doctype html>
<html lang="cs"><meta charset="utf-8"><title>PicsViewer – tisk</title>
<style>
  @page { margin: 11mm; }
  html, body { height: 100%; margin: 0; background: white; }
  body { display: grid; place-items: center; }
  img { width: 100%; height: 100%; max-height: 100vh; object-fit: contain; }
</style>
<img src="preview.EXTENSION" alt="">
</html>`;

export async function renderPrintPage(parent, bytes, mime, render) {
  const suffix = suffixes.get(mime);
  if (!suffix || !ArrayBuffer.isView(bytes) || !bytes.byteLength || bytes.byteLength > 120 * 1024 * 1024) {
    throw new Error('Náhled nelze vytisknout.');
  }
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'picsviewer-print-'));
  let window;
  try {
    const page = path.join(directory, 'print.html');
    await Promise.all([
      fs.writeFile(page, printPage.replace('EXTENSION', suffix)),
      fs.writeFile(path.join(directory, `preview.${suffix}`), bytes),
    ]);
    window = new BrowserWindow({ show: false, parent, webPreferences: { sandbox: true } });
    await window.loadFile(page);
    const ready = await window.webContents.executeJavaScript('document.images[0].decode().then(() => true)');
    if (!ready) throw new Error('Náhled pro tisk se nepodařilo načíst.');
    return await render(window.webContents);
  } finally {
    if (window && !window.isDestroyed()) window.destroy();
    await fs.rm(directory, { recursive: true, force: true });
  }
}

export function printPreview(parent, bytes, mime, options) {
  return renderPrintPage(parent, bytes, mime, (contents) => new Promise((resolve, reject) => {
    contents.print({ landscape: options?.landscape === true, printBackground: true }, (success, reason) => {
      if (success) resolve({ success: true });
      else if (/cancel/i.test(reason)) resolve({ success: false, canceled: true });
      else reject(new Error(reason || 'Tiskárnu se nepodařilo otevřít.'));
    });
  }));
}
