/* Address helpers, saved paths, pane sizing and the technical inspector. */
export const element = (id) => document.getElementById(id);
export const decimal = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('cs-CZ');
const date = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' });
const kinds = { folder: 'Složka', image: 'Obrázek', document: 'Dokument', archive: 'Archiv ZIP' };

export const locationKey = (location) => location ? JSON.stringify([
  location.path, Boolean(location.archive), location.folder || '',
]) : '';

export function locationText(location) {
  if (!location) return '';
  return location.archive && location.folder ? `${location.path} :: ${location.folder}` : location.path;
}

export function fullName(entry) {
  return entry.member ? `${entry.path} :: ${entry.member}` : entry.path;
}

export function fileType(entry) {
  if (entry.kind === 'folder') return 'DIR';
  return entry.name.match(/\.([^./\\]+)$/)?.[1].toUpperCase() || kinds[entry.kind];
}

export function shortSize(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '';
  if (bytes < 1000) return `${whole.format(bytes)} B`;
  if (bytes < 1_000_000) return `${decimal.format(bytes / 1000)} kB`;
  if (bytes < 1_000_000_000) return `${decimal.format(bytes / 1_000_000)} MB`;
  return `${decimal.format(bytes / 1_000_000_000)} GB`;
}

function pathPieces(location) {
  const fullPath = location.path;
  const windowsRoot = fullPath.match(/^(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+\\?)/)?.[0];
  const root = windowsRoot || (fullPath.startsWith('/') ? '/' : '');
  const sep = windowsRoot?.includes('\\') ? '\\' : '/';
  let path = root;
  const crumbs = root ? [{ label: root, location: { path: root } }] : [];
  const parts = fullPath.slice(root.length).split(windowsRoot ? /[\\/]/ : '/').filter(Boolean);
  for (const [index, label] of parts.entries()) {
    path = path ? path + (path.endsWith(sep) ? '' : sep) + label : label;
    const archive = location.archive && index === parts.length - 1;
    crumbs.push({ label, location: archive ? { path: fullPath, archive: true, folder: '' } : { path } });
  }
  let folder = '';
  for (const label of (location.folder || '').split('/').filter(Boolean)) {
    folder += (folder ? '/' : '') + label;
    crumbs.push({ label, location: { path: fullPath, archive: true, folder } });
  }
  return crumbs;
}

export function renderBreadcrumbs(location, navigate) {
  const nav = element('breadcrumbs');
  nav.replaceChildren();
  nav.hidden = !location;
  if (!location) return;
  const parts = pathPieces(location);
  const fragment = document.createDocumentFragment();
  for (const [index, part] of parts.entries()) {
    if (index) {
      const chevron = document.createElement('span');
      chevron.textContent = '›';
      chevron.setAttribute('aria-hidden', 'true');
      fragment.append(chevron);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.title = locationText(part.location);
    button.textContent = part.label;
    if (index === parts.length - 1) button.setAttribute('aria-current', 'location');
    else button.addEventListener('click', () => navigate(part.location));
    fragment.append(button);
  }
  nav.append(fragment);
  nav.scrollLeft = nav.scrollWidth;
}

export function renderFavorites(favorites, current, navigate) {
  const items = element('favorite-paths');
  items.replaceChildren();
  const existing = favorites.some((favorite) => locationKey(favorite.location) === locationKey(current));
  element('favorite-toggle-label').textContent = existing ? 'Odebrat tuto cestu' : 'Přidat tuto cestu';
  element('favorite-toggle-label').closest('button').disabled = !current;
  if (!favorites.length) {
    const message = document.createElement('p');
    message.textContent = 'Žádné uložené cesty';
    items.append(message);
  }
  for (const favorite of favorites) {
    const button = document.createElement('button');
    const label = document.createElement('span');
    button.type = 'button';
    button.title = locationText(favorite.location);
    label.textContent = favorite.label;
    button.append(label);
    button.addEventListener('click', () => {
      element('favorite-menu').open = false;
      navigate(favorite.location);
    });
    items.append(button);
  }
}

function section(title, rows) {
  const panel = document.createElement('section');
  panel.className = 'meta-section';
  const heading = document.createElement('h3');
  heading.textContent = title;
  const list = document.createElement('dl');
  for (const [label, value, mono] of rows) {
    if (value === undefined || value === null || value === '') continue;
    const row = document.createElement('div');
    row.className = 'meta-row';
    const name = document.createElement('dt');
    const data = document.createElement('dd');
    name.textContent = label;
    data.textContent = Array.isArray(value) ? value.join(', ') : String(value);
    if (mono) data.className = 'value-mono';
    row.append(name, data);
    list.append(row);
  }
  panel.append(heading, list);
  return panel;
}

function attributesText(attributes) {
  if (!attributes || typeof attributes !== 'object') return attributes;
  if (Array.isArray(attributes)) return attributes.join(', ');
  return Object.entries(attributes).filter(([, value]) => value).map(([name, value]) => (
    value === true ? name : `${name} = ${value}`
  )).join(', ');
}

export function renderInspector(entry, info, copyPath) {
  const target = element('metadata');
  target.replaceChildren();
  if (!entry) {
    const message = document.createElement('p');
    message.textContent = 'Vyberte soubor ze seznamu.';
    target.append(message);
    return;
  }
  const time = entry.modified ? new Date(entry.modified) : null;
  const file = section('Soubor', [
    ['Název', entry.name],
    ['Typ', kinds[entry.kind]],
    ['Přípona', entry.kind === 'folder' ? undefined : fileType(entry), true],
    ['Velikost', Number.isFinite(entry.size) && entry.kind !== 'folder'
      ? `${decimal.format(entry.size / 1000)} kB (${whole.format(entry.size)} B)` : undefined, true],
    ['V ZIPu', Number.isFinite(entry.compressedSize) ? shortSize(entry.compressedSize) : undefined, true],
    ['Změněno', time && Number.isFinite(time.getTime()) ? date.format(time) : undefined],
    ['Atributy', attributesText(entry.attributes)],
    ['Cesta', fullName(entry), true],
  ]);
  const copy = document.createElement('button');
  copy.className = 'meta-copy';
  copy.textContent = 'Kopírovat cestu';
  copy.addEventListener('click', () => copyPath(fullName(entry)));
  file.append(copy);
  target.append(file);
  if (!info) return;
  target.append(section(entry.kind === 'document' ? 'Náhled dokumentu' : 'Obraz', [
    ['Formát', info.format, true],
    ['Rozlišení', info.width && info.height ? `${info.width} × ${info.height} px` : undefined, true],
    ['Náhled', info.previewWidth && info.previewHeight && (info.previewWidth !== info.width || info.previewHeight !== info.height)
      ? `${info.previewWidth} × ${info.previewHeight} px` : undefined, true],
    ['Barevný prostor', info.colorSpace],
    ['Bitová hloubka', info.depth != null ? `${info.depth} bitů / ${info.palette ? 'index' : 'kanál'}` : undefined],
    ['Kanály', info.channels, true],
    ['Počet snímků', entry.kind === 'image' ? info.frames : undefined, true],
    ['Počet stran', info.pages ?? info.pageCount, true],
    ['Orientace', info.orientation, true],
    ['Podrobnosti', info.note],
  ]));
  const embedded = Object.entries(info.metadata || {}).filter(([, value]) => value != null && value !== '');
  if (embedded.length) target.append(section('Vložená metadata', embedded));
}

const splitters = [
  { id: 'list-splitter', panel: 'files-panel', key: 'listWidth', property: '--list-width', sign: 1 },
  { id: 'inspector-splitter', panel: 'inspector', key: 'inspectorWidth', property: '--inspector-width', sign: -1 },
];
const safeWidth = (width) => Math.min(650, Math.max(175, Math.round(width)));

export function applyPanelLayout(settings) {
  const workspace = element('workspace');
  for (const split of splitters) {
    if (Number.isFinite(settings[split.key])) {
      const width = safeWidth(settings[split.key]);
      workspace.style.setProperty(split.property, `${width}px`);
      const divider = element(split.id);
      divider.setAttribute('aria-valuemin', '175');
      divider.setAttribute('aria-valuemax', '650');
      divider.setAttribute('aria-valuenow', String(width));
    }
  }
  element('files-panel').hidden = element('list-splitter').hidden = !settings.showSidebar;
  element('inspector').hidden = element('inspector-splitter').hidden = !settings.showInspector;
  element('toggle-sidebar').setAttribute('aria-pressed', String(settings.showSidebar));
  element('toggle-inspector').setAttribute('aria-pressed', String(settings.showInspector));
  element('view-mode').textContent = settings.view === 'thumbnails' ? 'Podrobný seznam' : 'Náhledy v seznamu';
  element('preview-stage').dataset.background = settings.background;
}

export function installSplitters(save) {
  for (const split of splitters) {
    const divider = element(split.id);
    const workspace = element('workspace');
    let drag;
    const commit = (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      const { width, start, x } = drag;
      drag = undefined;
      document.body.classList.remove('resizing');
      divider.classList.remove('is-dragging');
      if (x !== start) save({ [split.key]: width });
    };
    divider.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      const width = element(split.panel).getBoundingClientRect().width;
      drag = { start: event.clientX, x: event.clientX, initial: width, width, pointerId: event.pointerId };
      divider.setPointerCapture(event.pointerId);
      divider.classList.add('is-dragging');
      document.body.classList.add('resizing');
    });
    divider.addEventListener('pointermove', (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      drag.x = event.clientX;
      drag.width = safeWidth(drag.initial + split.sign * (drag.x - drag.start));
      workspace.style.setProperty(split.property, `${drag.width}px`);
    });
    divider.addEventListener('pointerup', commit);
    divider.addEventListener('pointercancel', commit);
    divider.addEventListener('lostpointercapture', commit);
    divider.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const direction = event.key === 'ArrowRight' ? 1 : -1;
      const width = element(split.panel).getBoundingClientRect().width;
      save({ [split.key]: safeWidth(width + direction * split.sign * 12) });
    });
  }
}
