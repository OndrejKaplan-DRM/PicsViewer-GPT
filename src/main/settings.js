// Schéma přenosných předvoleb a atomický zápis do složky aplikace.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import schema from './settings-schema.json' with { type: 'json' };

function cleanLocation(value) {
  if (!value || typeof value.path !== 'string' || !path.isAbsolute(value.path)) return null;
  if (!value.archive) return { path: value.path };
  const folder = typeof value.folder === 'string' ? value.folder : '';
  return { path: value.path, archive: true, folder };
}

function cleanFavorites(value, rule) {
  if (!Array.isArray(value)) return rule.default;
  return value.flatMap((item) => {
    const location = cleanLocation(item?.location);
    if (!location || typeof item.label !== 'string' || !item.label.trim()) return [];
    return [{ label: item.label.trim().slice(0, 180), location }];
  }).slice(0, rule.max);
}

function cleanWindow(value) {
  const rect = value?.bounds;
  if (!rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isInteger)) return null;
  if (rect.width < 700 || rect.height < 460 || rect.width > 16000 || rect.height > 10000) return null;
  return {
    bounds: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    maximized: value.maximized === true,
  };
}

const validators = {
  boolean: (value, rule) => typeof value === 'boolean' ? value : rule.default,
  integer: (value, rule) => Number.isInteger(value) ? Math.min(rule.max, Math.max(rule.min, value)) : rule.default,
  enum: (value, rule) => rule.values.includes(value) ? value : rule.default,
  location: cleanLocation,
  favorites: cleanFavorites,
  window: cleanWindow,
};

export function sanitizeSettings(input) {
  const values = input && typeof input === 'object' ? input : {};
  return Object.fromEntries(Object.entries(schema).map(([key, rule]) => [key, validators[rule.type](values[key], rule)]));
}

export function createSettingsStore(directory) {
  const filename = path.join(directory, 'settings.json');
  let settings = sanitizeSettings({});
  let writes = Promise.resolve();
  return {
    async load() {
      try {
        settings = sanitizeSettings(JSON.parse(await fs.readFile(filename, 'utf8')));
      } catch (error) {
        if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
      }
      return this.get();
    },
    get() {
      return structuredClone(settings);
    },
    update(patch) {
      const nextWrite = writes.then(async () => {
        const next = sanitizeSettings({ ...settings, ...patch });
        if (JSON.stringify(next) === JSON.stringify(settings)) return this.get();
        await fs.mkdir(directory, { recursive: true });
        const temp = path.join(directory, `.settings-${randomUUID()}.tmp`);
        try {
          await fs.writeFile(temp, `${JSON.stringify(next, null, 2)}\n`, { flag: 'wx' });
          await fs.rename(temp, filename);
        } finally {
          await fs.rm(temp, { force: true });
        }
        settings = next;
        return this.get();
      });
      writes = nextWrite.catch(() => {});
      return nextWrite;
    },
    flush: () => writes,
  };
}
