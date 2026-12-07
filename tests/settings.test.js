// Persistenční testy včetně obnovy po přerušení a souběžných změn.
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createSettingsStore, sanitizeSettings } from '../src/main/settings.js';

test('předvolby opraví zastaralé nebo neplatné hodnoty', () => {
  const root = path.resolve('test-fixtures');
  const settings = sanitizeSettings({
    pageStep: 5000,
    view: 'neznámý',
    lastLocation: { path: root, archive: true, folder: 'fotky' },
    favorites: [{ label: '  Fotky  ', location: { path: root } }, { label: 'x', location: { path: 'relative' } }],
    window: { bounds: { x: 0, y: 0, width: 21, height: 9 } },
    unrecognized: 'odstranit',
  });
  assert.equal(settings.pageStep, 500);
  assert.equal(settings.view, 'details');
  assert.equal(settings.lastLocation.folder, 'fotky');
  assert.deepEqual(settings.favorites, [{ label: 'Fotky', location: { path: root } }]);
  assert.equal(settings.window, null);
  assert.ok(!Object.hasOwn(settings, 'unrecognized'));
});

test('souběžné zápisy neztratí změny a udrží validní JSON', async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'picsviewer-settings-'));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(path.join(directory, 'settings.json'), '{');
  const store = createSettingsStore(directory);
  assert.equal((await store.load()).pageStep, 50);
  await Promise.all([
    store.update({ pageStep: 28 }),
    store.update({ showInspector: false }),
    store.update({ favorites: [{ label: 'Test', location: { path: directory } }] }),
  ]);
  await store.flush();
  const restored = await createSettingsStore(directory).load();
  assert.equal(restored.pageStep, 28);
  assert.equal(restored.showInspector, false);
  assert.equal(restored.favorites[0].location.path, directory);
  assert.deepEqual(await fs.readdir(directory), ['settings.json']);
});
