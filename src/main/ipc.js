// Mapování povolených požadavků z hlavního okna na místní služby.
import { app, clipboard, dialog, ipcMain } from 'electron';
import path from 'node:path';
import { listLocation, openTarget } from './library.js';
import { documentPreview } from './documents.js';
import { encodedFormats } from './formats.js';
import { exportBatch, exportImage, imagePreview } from './media.js';
import { printPreview } from './print.js';
import { sanitizeSettings } from './settings.js';

async function chooseTarget(window, kind, current) {
  if (kind !== 'folder' && kind !== 'file') throw new Error('Neznámý typ výběru.');
  const result = await dialog.showOpenDialog(window, {
    title: kind === 'folder' ? 'Otevřít složku' : 'Otevřít soubor',
    defaultPath: current?.path || app.getPath('pictures'),
    properties: [kind === 'folder' ? 'openDirectory' : 'openFile'],
  });
  return result.canceled ? null : result.filePaths[0];
}

async function chooseOutput(window, suggestion, format, current) {
  const basename = typeof suggestion === 'string' && suggestion ? suggestion : 'obrazek.png';
  const currentDirectory = current?.archive ? path.dirname(current.path) : current?.path;
  const defaultPath = path.isAbsolute(basename) ? basename : path.join(currentDirectory || app.getPath('pictures'), path.basename(basename));
  const filters = Object.hasOwn(encodedFormats, format)
    ? [{ name: format.toUpperCase(), extensions: encodedFormats[format].extensions.map((extension) => extension.slice(1)) }]
    : [];
  const result = await dialog.showSaveDialog(window, { title: 'Uložit kopii obrázku', defaultPath, filters });
  return result.canceled ? null : result.filePath;
}

export function registerOperations({ getWindow, rendererUrl, store, takeTarget }) {
  const operations = {
    list: (_event, location) => listLocation(location),
    'open-target': (_event, target) => openTarget(target),
    'initial-target': () => takeTarget(),
    'choose-target': (_event, kind) => chooseTarget(getWindow(), kind, store.get().lastLocation),
    'choose-output': (_event, suggestion, format) => chooseOutput(getWindow(), suggestion, format, store.get().lastLocation),
    preview: (_event, entry, options) => {
      if (entry?.kind === 'document') return documentPreview(entry, options);
      if (entry?.kind === 'image') return imagePreview(entry, options);
      throw new Error('Tento typ souboru nemá náhled.');
    },
    export: (_event, entry, filename, options) => exportImage(entry, filename, options),
    batch: async (event, entries, directory, options) => {
      const notify = (value) => {
        if (!event.sender.isDestroyed()) event.sender.send('viewer:batch-progress', value);
      };
      const value = await exportBatch(entries, directory, options, notify);
      if (!Array.isArray(value)) return value;
      const failed = value.filter((result) => result.error).length;
      return { results: value, succeeded: value.length - failed, failed };
    },
    settings: () => store.get(),
    'default-settings': () => sanitizeSettings({}),
    'save-settings': (_event, patch) => store.update(patch),
    'app-version': () => app.getVersion(),
    quit: () => { getWindow().close(); },
    fullscreen: () => {
      const window = getWindow();
      const fullscreen = !window.isFullScreen();
      window.setFullScreen(fullscreen);
      return fullscreen;
    },
    clipboard: (_event, text) => clipboard.writeText(String(text)),
    print: (_event, bytes, mime, options) => printPreview(getWindow(), bytes, mime, options),
  };
  for (const [channel, operation] of Object.entries(operations)) {
    ipcMain.handle(`viewer:${channel}`, (event, ...inputs) => {
      if (event.sender !== getWindow()?.webContents || event.senderFrame?.url !== rendererUrl) {
        throw new Error('Požadavek přišel z nepovoleného okna.');
      }
      return operation(event, ...inputs);
    });
  }
}
