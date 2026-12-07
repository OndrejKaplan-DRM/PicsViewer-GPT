// Hlavní proces Electronu, přenosná data a životní cyklus okna.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, Menu, screen } from 'electron';
import { createSettingsStore } from './settings.js';
import { registerOperations } from './ipc.js';

const preload = fileURLToPath(new URL('./preload.cjs', import.meta.url));
const renderer = new URL('../renderer/index.html', import.meta.url);
const appDirectory = app.isPackaged ? path.dirname(app.getPath('exe')) : app.getAppPath();
const dataDirectory = path.resolve(process.env.PICSVIEWER_DATA_DIR || path.join(appDirectory, 'data'));
let window;
let pendingTarget = getExternalTarget(process.argv, process.cwd());
let rendererListening = false;

function getExternalTarget(args, directory) {
  const paths = args.slice(1).filter((arg) => arg && !arg.startsWith('-'));
  const file = paths[process.defaultApp ? 1 : 0];
  return file ? path.resolve(directory, file) : null;
}

function takeTarget() {
  const target = pendingTarget;
  pendingTarget = null;
  rendererListening = true;
  return target;
}

function showTarget(target) {
  if (target) pendingTarget = target;
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.focus();
  if (target && rendererListening) {
    pendingTarget = null;
    window.webContents.send('viewer:external-open', target);
  }
}

function usableBounds(saved) {
  if (!saved) return {};
  const visible = screen.getAllDisplays().some(({ workArea }) => {
    const width = Math.min(saved.x + saved.width, workArea.x + workArea.width) - Math.max(saved.x, workArea.x);
    const height = Math.min(saved.y + saved.height, workArea.y + workArea.height) - Math.max(saved.y, workArea.y);
    return width >= 160 && height >= 100;
  });
  return visible ? saved : {};
}

function createWindow(store) {
  const saved = store.get().window;
  const current = new BrowserWindow({
    width: 1280, height: 800, minWidth: 700, minHeight: 460,
    ...usableBounds(saved?.bounds),
    show: false, title: 'PicsViewer', backgroundColor: '#d8dfe8',
    webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window = current;
  rendererListening = false;
  current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  current.webContents.on('will-navigate', (event) => event.preventDefault());
  current.once('ready-to-show', () => {
    if (saved?.maximized) current.maximize();
    current.show();
  });
  let closing = false;
  current.on('close', (event) => {
    if (closing) return;
    event.preventDefault();
    closing = true;
    const state = { bounds: current.getNormalBounds(), maximized: current.isMaximized() };
    store.update({ window: state }).catch(console.error).finally(() => current.close());
  });
  current.on('closed', () => { if (window === current) window = null; });
  return current.loadURL(renderer.href);
}

async function start() {
  const runtimeDirectory = path.join(dataDirectory, 'runtime');
  mkdirSync(runtimeDirectory, { recursive: true });
  app.setPath('userData', runtimeDirectory);
  app.setPath('sessionData', runtimeDirectory);
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.on('open-file', (event, filename) => {
    event.preventDefault();
    showTarget(filename);
  });
  app.on('second-instance', (_event, argv, directory) => showTarget(getExternalTarget(argv, directory)));
  await app.whenReady();
  const store = createSettingsStore(dataDirectory);
  await store.load();
  Menu.setApplicationMenu(null);
  registerOperations({ getWindow: () => window, rendererUrl: renderer.href, store, takeTarget });
  await createWindow(store);
  app.on('activate', () => { if (!window) void createWindow(store).catch(reportStartFailure); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}

function reportStartFailure(error) {
  console.error(error);
  dialog.showErrorBox('PicsViewer se nepodařilo spustit', error.message);
  app.exit(1);
}

start().catch(reportStartFailure);
