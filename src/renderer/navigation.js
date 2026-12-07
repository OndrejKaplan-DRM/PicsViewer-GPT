/* Location loading with bounded navigation history and selection recall. */
import { element, locationKey, locationText } from './panels.js';

export function errorText(error) {
  const message = String(error?.message || error || 'Neznámá chyba.').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  if (message.includes('ENOENT:')) return 'Zadaná cesta nebo soubor neexistuje.';
  if (/EACCES:|EPERM:/.test(message)) return 'Ke zvolené cestě není přístup.';
  return message;
}

export function createNavigation({ api, getActive, onLoad, status }) {
  let current = null;
  let parent = null;
  let history = [];
  let historyIndex = -1;
  let revision = 0;
  let choosing = false;
  const remembered = new Map();

  function controls() {
    element('back-folder').disabled = historyIndex < 1;
    element('forward-folder').disabled = historyIndex < 0 || historyIndex === history.length - 1;
    element('parent-folder').disabled = !parent;
    element('reload-folder').disabled = !current;
  }

  function remember() {
    if (!current || !getActive()) return;
    const key = locationKey(current);
    remembered.delete(key);
    remembered.set(key, getActive().id);
    while (remembered.size > 64) remembered.delete(remembered.keys().next().value);
  }

  async function load(location, currentRevision, { preferred, member, historySlot, keepFilter = false } = {}) {
    const result = await api.list(location);
    if (revision !== currentRevision) return false;
    if (member) {
      preferred = result.entries.find((entry) => entry.member === member)?.id;
      if (!preferred) throw new Error('Položka v ZIPu už neexistuje.');
    }
    remember();
    const previousKey = locationKey(current);
    const nextKey = locationKey(result.location);
    current = result.location;
    parent = result.parent;
    if (historySlot !== undefined) historyIndex = historySlot;
    else if (previousKey !== nextKey) {
      history = history.slice(0, historyIndex + 1);
      history.push(current);
      if (history.length > 64) history.shift();
      historyIndex = history.length - 1;
    }
    element('path-input').value = locationText(current);
    controls();
    onLoad(result, preferred ?? remembered.get(nextKey), keepFilter || previousKey === nextKey);
    return true;
  }

  function report(error, currentRevision) {
    if (revision === currentRevision) status(errorText(error), true);
    return false;
  }

  async function to(location, options) {
    if (!location) return false;
    const next = ++revision;
    status('Načítám složku…');
    try {
      return await load(location, next, options);
    } catch (error) {
      return report(error, next);
    }
  }

  async function open(path) {
    if (typeof path !== 'string' || !path.trim()) return false;
    const next = ++revision;
    status('Otevírám cestu…');
    try {
      const typed = path.startsWith('"') && path.endsWith('"') ? path.slice(1, -1) : path;
      const archive = /^(.*\.zip) :: (.+)$/i.exec(typed);
      if (archive) return await openArchiveAddress(archive[1], archive[2], next);
      const target = await api.openTarget(typed);
      if (next !== revision) return false;
      return await load(target.location, next, { preferred: target.selectedId });
    } catch (error) {
      return report(error, next);
    }
  }

  async function openArchiveAddress(path, member, next) {
    const location = { path, archive: true, folder: member };
    try {
      return await load(location, next);
    } catch (error) {
      if (next !== revision || errorText(error) !== 'Složka v archivu už neexistuje.') throw error;
      const separator = member.lastIndexOf('/');
      return load({ ...location, folder: separator < 0 ? '' : member.slice(0, separator) }, next, { member });
    }
  }

  async function choose(kind) {
    if (choosing) return false;
    choosing = true;
    try {
      const picked = await api.chooseTarget(kind);
      return picked ? await open(picked) : false;
    } catch (error) {
      status(errorText(error), true);
      return false;
    } finally {
      choosing = false;
    }
  }

  function historyStep(delta) {
    const index = historyIndex + delta;
    return to(history[index], { historySlot: index });
  }

  function up() {
    const preferred = current?.archive && current.folder
      ? JSON.stringify([current.path, current.folder])
      : current?.path;
    return to(parent, { preferred });
  }

  return {
    to, open, choose, up,
    reload: () => to(current, { preferred: getActive()?.id, keepFilter: true }),
    back: () => historyStep(-1),
    forward: () => historyStep(1),
    location: () => current,
    revision: () => revision,
  };
}
