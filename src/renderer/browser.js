/* Desktop viewer composition and the commands shared by toolbar and keyboard. */
import { createFileList, previewable } from './file-list.js';
import { createNavigation, errorText } from './navigation.js';
import { createOperations } from './operations.js';
import {
  applyPanelLayout, element, fileType, fullName, installSplitters, locationKey, locationText,
  renderBreadcrumbs, renderFavorites, renderInspector, shortSize,
} from './panels.js';
import { createPreviewCache } from './preview-cache.js';
import { installKeyboard } from './shortcuts.js';
import { createViewport } from './viewport.js';

const api = window.pics;
const previewOptions = { maxSize: 1700 };
const thumbnailsOptions = { maxSize: 152, metadata: false, animate: false };
let settings;
let selectionKey;
let generation = 0;
let loadingTimer;
let enhanced = false;
let fullscreen = false;

function status(message, error = false) {
  const target = element('status-message');
  target.textContent = message;
  target.dataset.error = String(error);
  target.title = message;
}

function report(error) {
  status(errorText(error), true);
}

function commitSettings(patch) {
  Object.assign(settings, patch);
  return Promise.resolve(api.saveSettings(patch)).then(() => true).catch((error) => {
    report(error);
    return false;
  });
}

function applySettings(patch) {
  const oldMode = settings.zoomMode;
  const refreshList = ['sortKey', 'sortDirection', 'view'].some((key) => key in patch && patch[key] !== settings[key]);
  const saved = commitSettings(patch);
  applyPanelLayout(settings);
  renderFavorites(settings.favorites, navigation.location(), navigation.to);
  if (refreshList) files.update({ settings, openLocation: Boolean(navigation.location()) });
  if (settings.zoomMode !== oldMode && viewport.current()) viewport.setMode(settings.zoomMode);
  return saved;
}

function copyPath(text) {
  Promise.resolve(api.clipboard(text)).then(() => status('Cesta zkopírována.')).catch(report);
}

const cache = createPreviewCache(api);
const viewport = createViewport({ zoomChanged: (_mode, scale) => refinePreview(scale) });
const navigation = createNavigation({ api, getActive: () => files.current(), onLoad: showLocation, status });
const files = createFileList({
  onSelect: showSelection,
  onOpen: openEntry,
  thumbnails: (entry) => cache.get(entry, thumbnailsOptions, 2),
});

function showLocation({ location, entries }, preferred, keepFilter) {
  selectionKey = undefined;
  if (!keepFilter) element('file-filter').value = '';
  renderBreadcrumbs(location, navigation.to);
  renderFavorites(settings.favorites, location, navigation.to);
  if (locationKey(location) !== locationKey(settings.lastLocation)) void commitSettings({ lastLocation: location });
  files.update({ entries, settings, preferred, fresh: true });
}

function updateSelectionActions(entry) {
  const picked = files.selection();
  element('edit-image').disabled = entry?.kind !== 'image';
  element('convert-batch').disabled = !picked.some((item) => item.kind === 'image');
  element('print-file').disabled = !previewable(entry);
  const position = files.position();
  element('preview-position').textContent = position ? `${position[0]} / ${position[1]}` : '';
  return picked.length;
}

function selectionStatus(entry) {
  const count = updateSelectionActions(entry);
  if (count > 1) status(`Vybráno položek: ${count}`);
  else if (entry?.kind === 'folder') status(fullName(entry));
  else if (entry) status([entry.name, fileType(entry), shortSize(entry.size)].filter(Boolean).join('   ·   '));
  else status(navigation.location() ? locationText(navigation.location()) : 'Připraveno');
}

function showSelection(entry) {
  selectionStatus(entry);
  if ((entry?.id ?? null) === selectionKey) return;
  selectionKey = entry?.id ?? null;
  const revision = ++generation;
  clearTimeout(loadingTimer);
  enhanced = false;
  element('preview-title').textContent = entry?.name || 'Náhled';
  renderInspector(entry, null, copyPath);
  if (!entry) {
    const opened = Boolean(navigation.location());
    viewport.empty(opened ? 'Není co zobrazit' : 'Otevřete složku nebo soubor',
      opened ? 'Vyberte soubor ze seznamu nebo změňte filtr.' : 'Podporovaný soubor sem můžete také přetáhnout.', !opened);
    return;
  }
  if (!previewable(entry)) {
    const archive = entry.kind === 'archive';
    viewport.empty(archive ? 'Archiv ZIP' : 'Složka', 'Otevřete klávesou Enter nebo dvojklikem.');
    return;
  }
  viewport.empty('Načítám náhled…', entry.name);
  loadingTimer = setTimeout(() => { void loadPreview(entry, revision); }, 36);
}

async function loadPreview(entry, revision) {
  try {
    const preview = await cache.get(entry, previewOptions);
    if (revision !== generation) return;
    const available = await viewport.show(entry, preview, { initial: settings.zoomMode });
    if (revision !== generation || !available) return;
    renderInspector(entry, preview.info, copyPath);
    selectionStatus(entry);
    refinePreview(viewport.scale());
    for (const neighbor of files.surroundings()) {
      if (neighbor.kind === 'image') void cache.get(neighbor, previewOptions, 1).catch(() => {});
    }
  } catch (error) {
    if (revision !== generation) return;
    viewport.empty('Náhled se nepodařilo zobrazit', errorText(error));
    report(error);
  }
}

function refinePreview(scale) {
  const view = viewport.current();
  if (enhanced || view?.entry.kind !== 'image') return;
  const info = view.result.info;
  if (!info?.previewWidth || !info.previewHeight) return;
  const enlargedBeyondPreview = scale < 1 &&
    (info.width * scale > info.previewWidth * 1.05 || info.height * scale > info.previewHeight * 1.05);
  if (!(scale >= 1 && viewport.mode() !== 'fit') && !enlargedBeyondPreview) return;
  enhanced = true;
  const revision = generation;
  void cache.get(view.entry, { ...previewOptions, full: true }).then(async (larger) => {
    if (revision !== generation) return;
    const available = await viewport.show(view.entry, larger, { preserve: true });
    if (revision === generation && available) renderInspector(view.entry, larger.info, copyPath);
  }).catch(() => {});
}

function openEntry(entry) {
  if (entry?.location) return navigation.to(entry.location);
  if (previewable(entry) && viewport.current()) return viewport.toggle();
}

function favorite() {
  const location = navigation.location();
  if (!location) return;
  const key = locationKey(location);
  const matching = settings.favorites.find((item) => locationKey(item.location) === key);
  if (matching) {
    void applySettings({ favorites: settings.favorites.filter((item) => item !== matching) });
    status('Cesta odebrána z oblíbených.');
    return;
  }
  if (settings.favorites.length >= 32) {
    status('V oblíbených může být nejvýše 32 cest.', true);
    return;
  }
  const label = location.folder?.split('/').filter(Boolean).at(-1)
    || location.path.split(/[\\/]/).filter(Boolean).at(-1) || location.path;
  void applySettings({ favorites: [...settings.favorites, { label, location }] });
  status('Cesta přidána do oblíbených.');
}

function toggleFullscreen() {
  void Promise.resolve(api.toggleFullscreen()).then((value) => { fullscreen = value; }).catch(report);
}

function focusField(id) {
  const target = element(id);
  target.focus();
  target.select();
}

const operations = createOperations({
  api,
  active: files.current,
  selected: files.selection,
  status,
  applySettings,
  getSettings: () => settings,
  preview: viewport.current,
});

function setSort(key) {
  const description = { name: 'názvu', kind: 'typu', size: 'velikosti', modified: 'data změny' };
  const ascending = settings.sortKey !== key || settings.sortDirection === 'desc';
  void applySettings({ sortKey: key, sortDirection: ascending ? 'asc' : 'desc' });
  status(`Řazení podle ${description[key]} ${ascending ? 'vzestupně' : 'sestupně'}.`);
}

const commands = {
  'open-file': () => navigation.choose('file'),
  'open-folder': () => navigation.choose('folder'),
  'open-active': () => openEntry(files.current()),
  'mark-active': files.toggle,
  'select-all': files.selectAll,
  'toggle-favorite': favorite,
  'view-mode': () => applySettings({ view: settings.view === 'details' ? 'thumbnails' : 'details' }),
  'sort-modified': () => setSort('modified'),
  sidebar: () => applySettings({ showSidebar: !settings.showSidebar }),
  inspector: () => applySettings({ showInspector: !settings.showInspector }),
  address: () => focusField('path-input'),
  filter: () => {
    if (!settings.showSidebar) void applySettings({ showSidebar: true });
    focusField('file-filter');
  },
  parent: navigation.up,
  back: navigation.back,
  forward: navigation.forward,
  reload: navigation.reload,
  fullscreen: toggleFullscreen,
  escape: () => {
    if (!fullscreen) return false;
    toggleFullscreen();
    return true;
  },
  move: (event) => {
    const vertical = ['ArrowUp', 'ArrowDown'].includes(event.key);
    const forward = ['ArrowDown', 'ArrowRight'].includes(event.key);
    files.move((forward ? 1 : -1) * (vertical ? files.columns() : 1), event.shiftKey);
  },
  page: (event) => files.move((event.key === 'PageDown' ? 1 : -1) * settings.pageStep, event.shiftKey),
  edge: (event) => files.edge(event.key === 'End', event.shiftKey),
  'zoom-toggle': viewport.toggle,
  'zoom-in': viewport.zoomIn,
  'zoom-out': viewport.zoomOut,
  quit: () => { void Promise.resolve(api.quit()).catch(report); },
  ...operations,
};

function connectControls() {
  for (const button of document.querySelectorAll('[data-action]')) {
    button.addEventListener('click', () => {
      button.closest('details.menu')?.removeAttribute('open');
      commands[button.dataset.action]?.();
    });
  }
  for (const header of document.querySelectorAll('[data-sort]')) {
    header.addEventListener('click', () => setSort(header.dataset.sort));
  }
  document.addEventListener('click', (event) => {
    for (const menu of document.querySelectorAll('details.menu[open]')) {
      if (!menu.contains(event.target)) menu.open = false;
    }
  });
  element('path-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void navigation.open(element('path-input').value).then((opened) => {
      if (opened) element('file-list').focus({ preventScroll: true });
    });
  });
  element('file-filter').addEventListener('input', () => files.update({ settings, openLocation: Boolean(navigation.location()) }));
  document.addEventListener('dragover', (event) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  document.addEventListener('drop', (event) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file && api.pathForFile) void Promise.resolve(api.pathForFile(file)).then(navigation.open).catch(report);
  });
  installKeyboard(commands);
  installSplitters(applySettings);
}

async function start() {
  let receivedTarget;
  api.onOpenTarget((target) => {
    if (!settings) receivedTarget = target;
    else void navigation.open(target);
  });
  settings = await api.settings();
  applyPanelLayout(settings);
  renderFavorites(settings.favorites, null, navigation.to);
  connectControls();
  files.update({ settings, openLocation: false });
  const revision = navigation.revision();
  const initialTarget = receivedTarget || await api.initialTarget();
  if (navigation.revision() === revision) {
    if (initialTarget) await navigation.open(initialTarget);
    else if (settings.lastLocation) await navigation.to(settings.lastLocation);
  }
  document.documentElement.dataset.viewerReady = 'true';
}

void start().catch(report);
