/* File ordering, selection, and a virtual scrolling details/thumbnail list. */
import { element, fileType, fullName, shortSize } from './panels.js';

const rowHeight = 24;
const tileHeight = 106;
const tileWidth = 105;
const compare = new Intl.Collator('cs', { numeric: true, sensitivity: 'base' }).compare;
const glyphs = { folder: '▰', archive: '▥', image: '▧', document: '▤' };
const sortValue = {
  name: (entry) => entry.name,
  kind: fileType,
  size: (entry) => Number(entry.size) || 0,
  modified: (entry) => Number(new Date(entry.modified || 0)) || 0,
};

export const previewable = (entry) => entry?.kind === 'image' || entry?.kind === 'document';
const searchable = (text) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('cs');

function makeGlyph(entry) {
  const icon = document.createElement('span');
  icon.className = 'file-glyph';
  icon.dataset.kind = entry.kind;
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = glyphs[entry.kind] || '▤';
  return icon;
}

function makeCell(type, text = '') {
  const cell = document.createElement('span');
  cell.className = `file-cell ${type}`;
  cell.textContent = text;
  return cell;
}

export function createFileList({ onSelect, onOpen, thumbnails }) {
  const list = element('file-list');
  const space = element('file-list-space');
  const rendered = new Map();
  let activeId = null;
  let anchorId = null;
  let selectedIds = new Set();
  let records = [];
  let visible = [];
  let indexes = new Map();
  let options;
  let renderFrame = 0;
  let renderArea = { columns: 1, height: rowHeight, tile: false };
  let nextDomId = 0;

  function removeRow(row) {
    if (row.dataset.url) URL.revokeObjectURL(row.dataset.url);
    row.remove();
  }

  function clearRows() {
    for (const row of rendered.values()) removeRow(row);
    rendered.clear();
  }

  function makeRow(entry, tile) {
    const row = document.createElement('div');
    row.className = tile ? 'file-row tile' : 'file-row';
    row.id = `record-${++nextDomId}`;
    row.dataset.id = entry.id;
    row.dataset.kind = entry.kind;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-label', entry.name);
    row.title = fullName(entry);
    const name = makeCell('name');
    const label = document.createElement('span');
    label.className = 'file-label';
    label.textContent = entry.name;
    if (tile) {
      const picture = document.createElement('span');
      picture.className = 'tile-picture';
      picture.append(makeGlyph(entry));
      row.append(picture);
      if (entry.kind === 'image') {
        thumbnails(entry).then((preview) => {
          if (!row.isConnected) return;
          const url = URL.createObjectURL(new Blob([preview.bytes], { type: preview.mime }));
          const image = document.createElement('img');
          image.alt = '';
          image.draggable = false;
          image.src = url;
          row.dataset.url = url;
          picture.replaceChildren(image);
        }).catch(() => {});
      }
    } else {
      name.append(makeGlyph(entry));
    }
    name.append(label);
    row.append(name);
    if (!tile) {
      row.append(makeCell('kind', fileType(entry)), makeCell('size', entry.kind === 'folder' ? '' : shortSize(entry.size)));
    }
    return row;
  }

  function layout() {
    const tile = options?.view === 'thumbnails';
    const width = Math.max(list.clientWidth, 1);
    element('columns').style.paddingRight = `${list.offsetWidth - list.clientWidth}px`;
    const columns = tile ? Math.max(1, Math.floor(width / tileWidth)) : 1;
    const height = tile ? tileHeight : rowHeight;
    renderArea = { tile, columns, height, width };
    space.style.height = `${Math.ceil(visible.length / columns) * height}px`;
    const from = Math.max(0, Math.floor(list.scrollTop / height) - 2) * columns;
    const to = Math.min(visible.length, (Math.ceil((list.scrollTop + list.clientHeight) / height) + 2) * columns);
    const wanted = new Set();
    const fragment = document.createDocumentFragment();
    let activeRow;
    for (let index = from; index < to; index++) {
      const entry = visible[index];
      wanted.add(entry.id);
      let row = rendered.get(entry.id);
      if (!row) {
        row = makeRow(entry, tile);
        rendered.set(entry.id, row);
        fragment.append(row);
      }
      const columnWidth = width / columns;
      row.style.top = `${Math.floor(index / columns) * height + (tile ? 4 : 0)}px`;
      row.style.height = `${height - (tile ? 8 : 0)}px`;
      if (tile) {
        row.style.width = `${Math.max(1, columnWidth - 8)}px`;
        row.style.left = `${index % columns * columnWidth + 4}px`;
      }
      row.dataset.zebra = String(!tile && index % 2 === 1);
      row.dataset.cursor = String(entry.id === activeId);
      row.setAttribute('aria-selected', String(selectedIds.has(entry.id)));
      row.setAttribute('aria-posinset', String(index + 1));
      row.setAttribute('aria-setsize', String(visible.length));
      if (entry.id === activeId) activeRow = row;
    }
    for (const [id, row] of rendered) {
      if (wanted.has(id)) continue;
      removeRow(row);
      rendered.delete(id);
    }
    space.append(fragment);
    if (activeRow) list.setAttribute('aria-activedescendant', activeRow.id);
    else list.removeAttribute('aria-activedescendant');
  }

  function schedule() {
    if (renderFrame) return;
    renderFrame = requestAnimationFrame(() => {
      renderFrame = 0;
      layout();
    });
  }

  function scrollTo(id) {
    const index = indexes.get(id);
    if (index === undefined) return;
    const { columns, height } = renderArea;
    const top = Math.floor(index / columns) * height;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + height > list.scrollTop + list.clientHeight) list.scrollTop = top + height - list.clientHeight;
  }

  function current() {
    return visible[indexes.get(activeId)] || null;
  }

  function selection() {
    const picked = visible.filter((entry) => selectedIds.has(entry.id));
    return picked.length ? picked : current() ? [current()] : [];
  }

  function announce() {
    onSelect(current());
  }

  function choose(id, { extend = false, toggle = false, reveal = true } = {}) {
    if (!indexes.has(id)) return;
    activeId = id;
    if (extend && indexes.has(anchorId)) {
      const first = Math.min(indexes.get(anchorId), indexes.get(id));
      const last = Math.max(indexes.get(anchorId), indexes.get(id));
      selectedIds = new Set(visible.slice(first, last + 1).map((entry) => entry.id));
    } else if (toggle) {
      if (selectedIds.has(id)) selectedIds.delete(id);
      else selectedIds.add(id);
      anchorId = id;
    } else {
      selectedIds = new Set([id]);
      anchorId = id;
    }
    if (reveal) scrollTo(id);
    layout();
    announce();
  }

  function surroundings() {
    const index = indexes.get(activeId);
    if (index === undefined) return [];
    return [visible[index + 1], visible[index - 1]].filter(previewable);
  }

  function update({ entries = records, settings = options, preferred = activeId, fresh = false, openLocation = true } = {}) {
    const previousTile = renderArea.tile;
    records = entries;
    options = settings;
    const query = searchable(element('file-filter').value.trim());
    const direction = options.sortDirection === 'desc' ? -1 : 1;
    const value = sortValue[options.sortKey] || sortValue.name;
    visible = records.filter((entry) => !query || searchable(entry.name).includes(query)).sort((left, right) => {
      if ((left.kind === 'folder') !== (right.kind === 'folder')) return left.kind === 'folder' ? -1 : 1;
      const a = value(left);
      const b = value(right);
      const result = typeof a === 'number' ? a - b : compare(a, b);
      return direction * (result || compare(left.name, right.name) || compare(left.id, right.id));
    });
    indexes = new Map(visible.map((entry, index) => [entry.id, index]));
    if (fresh || previousTile !== (options.view === 'thumbnails')) clearRows();
    if (fresh) {
      list.scrollTop = 0;
      selectedIds = new Set();
      anchorId = null;
    }
    element('columns').hidden = options.view === 'thumbnails';
    for (const button of element('columns').querySelectorAll('[data-sort]')) {
      const active = options.sortKey === button.dataset.sort;
      button.setAttribute('aria-pressed', String(active));
      button.dataset.arrow = direction < 0 ? '▾' : '▴';
    }
    element('file-count').textContent = query ? `${visible.length} / ${records.length}` : String(visible.length);
    const empty = element('list-empty');
    empty.hidden = visible.length > 0;
    empty.textContent = query ? 'Filtru neodpovídá žádný soubor.' : openLocation ? 'Ve složce nejsou podporované soubory.' : 'Zatím není otevřená žádná složka.';
    const windowsPath = preferred && /^(?:[A-Za-z]:[\\/]|\\\\)/.test(preferred);
    const remembered = indexes.has(preferred) ? preferred : windowsPath
      ? visible.find((entry) => entry.id.toLowerCase() === preferred.toLowerCase())?.id : null;
    const next = remembered || (visible.find(previewable) || visible[0])?.id || null;
    const retained = [...selectedIds].filter((id) => indexes.has(id));
    selectedIds = new Set(retained.length ? retained : next ? [next] : []);
    activeId = next;
    if (!indexes.has(anchorId)) anchorId = next;
    layout();
    if (next) scrollTo(next);
    schedule();
    announce();
  }

  function move(delta, extend) {
    const index = indexes.get(activeId) ?? (delta > 0 ? -1 : visible.length);
    const next = visible[Math.max(0, Math.min(visible.length - 1, index + delta))];
    if (next) choose(next.id, { extend });
  }

  list.addEventListener('scroll', schedule, { passive: true });
  list.addEventListener('click', (event) => {
    const row = event.target.closest('.file-row');
    if (!row) return;
    list.focus({ preventScroll: true });
    choose(row.dataset.id, { extend: event.shiftKey, toggle: event.ctrlKey || event.metaKey, reveal: false });
  });
  list.addEventListener('dblclick', (event) => {
    if (event.target.closest('.file-row')) onOpen(current());
  });
  new ResizeObserver(schedule).observe(list);

  return {
    current, selection, surroundings, update, move,
    edge: (end, extend) => {
      const next = visible[end ? visible.length - 1 : 0];
      if (next) choose(next.id, { extend });
    },
    toggle: () => { if (current()) choose(activeId, { toggle: true }); },
    selectAll: () => {
      if (!visible.length) return;
      selectedIds = new Set(visible.map((entry) => entry.id));
      layout();
      announce();
    },
    position: () => activeId ? [indexes.get(activeId) + 1, visible.length] : null,
    columns: () => renderArea.columns,
  };
}
