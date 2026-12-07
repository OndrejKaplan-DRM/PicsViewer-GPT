// Uživatelské příkazy a nastavení mimo hlavní panel prohlížeče.
import { batchConvert, editImage } from './export-dialog.js';
import { operationDialog, previewUrl } from './operation-dialog.js';
import { KEY_HELP } from './shortcuts.js';

function printPreview({ api, entry, preview, status }) {
  const view = operationDialog('print-dialog', 'Tisk', `
    <p class="operation-file"></p>
    <fieldset class="operation-fields print-settings">
      <legend>Rozložení stránky</legend>
      <label class="operation-check"><input type="radio" name="orientation" value="portrait" checked> Na výšku</label>
      <label class="operation-check"><input type="radio" name="orientation" value="landscape"> Na šířku</label>
    </fieldset>
    <div class="print-paper" hidden><img alt="Náhled tisku"></div>`, 'Otevřít tisk…');
  if (!view) return;
  view.content.querySelector('.operation-file').textContent = entry.name;
  const paper = view.content.querySelector('.print-paper');
  const image = paper.querySelector('img');
  const orientation = view.form.elements.orientation;
  let url = null;
  function updateOrientation() {
    paper.classList.toggle('print-landscape', orientation.value === 'landscape');
  }
  function showPreview(result) {
    if (!view.dialog.open) return;
    if (url) URL.revokeObjectURL(url);
    url = previewUrl(result);
    image.src = url;
    paper.hidden = false;
  }
  if (preview?.entry?.id === entry.id && preview.result) showPreview(preview.result);
  else void api.preview(entry, { maxSize: 900 }).then(showPreview).catch(() => {
    if (view.dialog.open) view.message('Náhled tisku se nepodařilo načíst.', true);
  });
  view.form.addEventListener('change', updateOrientation);
  view.dialog.addEventListener('close', () => { if (url) URL.revokeObjectURL(url); }, { once: true });
  view.form.addEventListener('submit', () => {
    const landscape = orientation.value === 'landscape';
    void view.run(async () => {
      view.message('Připravuje se obraz pro tisk…');
      const result = await api.preview(entry, { maxSize: 3000 });
      const outcome = await api.print(result.bytes, result.mime, { landscape });
      if (outcome?.canceled) {
        view.message('Tisk byl zrušen.');
        return;
      }
      if (outcome?.success === false) throw new Error(outcome.error || 'Tisk se nepodařilo spustit.');
      status('Úloha odeslána k tisku.');
      view.close();
    });
  });
}

function openSettings({ api, getSettings, applySettings, status }) {
  const view = operationDialog('settings-dialog', 'Nastavení prohlížeče', `
    <fieldset class="operation-fields">
      <legend>Ovládání</legend>
      <label>Skok klávesami PgUp a PgDn <input name="pageStep" type="number" min="1" max="500" required></label>
      <label>Výchozí zvětšení <select name="zoomMode">
        <option value="fit">Přizpůsobit oknu</option><option value="actual">Skutečná velikost</option>
      </select></label>
    </fieldset>
    <fieldset class="operation-fields">
      <legend>Rozložení</legend>
      <label>Zobrazení souborů <select name="view">
        <option value="details">Podrobnosti</option><option value="thumbnails">Miniatury</option>
      </select></label>
      <label>Pozadí náhledu <select name="background">
        <option value="graphite">Tmavé</option><option value="light">Světlé</option><option value="checker">Šachovnice</option>
      </select></label>
      <label class="operation-check"><input name="showSidebar" type="checkbox"> Zobrazit seznam souborů</label>
      <label class="operation-check"><input name="showInspector" type="checkbox"> Zobrazit technické údaje</label>
      <button type="button" class="settings-reset">Obnovit výchozí rozložení</button>
    </fieldset>`, 'Uložit nastavení');
  if (!view) return;
  const fields = view.form.elements;
  let resetWidths = {};

  function fill(settings) {
    for (const [name, value] of Object.entries(settings)) {
      if (!fields[name]) continue;
      if (fields[name].type === 'checkbox') fields[name].checked = Boolean(value);
      else fields[name].value = value;
    }
  }
  fill(getSettings());
  view.content.querySelector('.settings-reset').addEventListener('click', () => {
    void view.run(async () => {
      const { view: listView, background, showSidebar, showInspector, listWidth, inspectorWidth } = await api.defaultSettings();
      fill({ view: listView, background, showSidebar, showInspector });
      resetWidths = { listWidth, inspectorWidth };
      view.message('Výchozí rozložení se použije po uložení.');
    });
  });
  view.form.addEventListener('submit', () => {
    const patch = {
      pageStep: fields.pageStep.valueAsNumber, zoomMode: fields.zoomMode.value,
      view: fields.view.value, background: fields.background.value,
      showSidebar: fields.showSidebar.checked, showInspector: fields.showInspector.checked,
      ...resetWidths,
    };
    void view.run(async () => {
      await applySettings(patch);
      status('Nastavení uloženo.');
      view.close();
    });
  });
}

function openHelp() {
  const view = operationDialog('help-dialog', 'Klávesové zkratky', '<dl class="shortcut-list"></dl>');
  if (!view) return;
  const list = view.content.querySelector('dl');
  for (const [sequence, action] of KEY_HELP) {
    const term = document.createElement('dt');
    const key = document.createElement('kbd');
    key.textContent = sequence;
    term.append(key);
    const description = document.createElement('dd');
    description.textContent = action;
    list.append(term, description);
  }
}

function openAbout(api) {
  const view = operationDialog('about-dialog', 'O aplikaci PicsViewer', `
    <p class="operation-file about-version" hidden></p>
    <p>Přenosný prohlížeč pro Ondřeje Kaplana. Pracuje se soubory v počítači a v ZIP archivech.</p>
    <p>Dokumentace, zdroje a licence jsou součástí distribuční složky.</p>`);
  if (!view) return;
  const label = view.content.querySelector('.about-version');
  void api.appVersion().then((version) => {
    if (!version || !view.dialog.open) return;
    label.textContent = `Verze ${version}`;
    label.hidden = false;
  }).catch(() => {
    if (view.dialog.open) view.message('Verzi aplikace se nepodařilo zjistit.', true);
  });
}

export function createOperations({ api, active, selected, status, applySettings, getSettings, preview }) {
  return {
    edit() {
      const entry = active();
      if (entry?.kind === 'image') editImage({ api, entry, preview: preview(), status });
      else status('Vyberte obrázek k úpravě.', true);
    },
    batch() {
      const entries = selected().filter((entry) => entry.kind === 'image');
      if (entries.length) batchConvert({ api, entries, status });
      else status('Vyberte obrázky k převodu.', true);
    },
    print() {
      const entry = active();
      if (entry?.kind === 'image' || entry?.kind === 'document') printPreview({ api, entry, preview: preview(), status });
      else status('Vyberte obrázek nebo dokument k tisku.', true);
    },
    settings() { openSettings({ api, getSettings, applySettings, status }); },
    help: openHelp,
    about() { openAbout(api); },
  };
}
