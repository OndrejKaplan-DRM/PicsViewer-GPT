// Volby uložení kopie a hromadného převodu.
import { bindCrop, cropMarkup } from './crop-control.js';
import { buttonOptions, operationDialog } from './operation-dialog.js';
import { MAX_DIMENSION } from '../main/raster-limits.js';

const COMMON_FORMATS = [
  ['jpeg', 'JPEG', 'jpg'], ['png', 'PNG', 'png'], ['webp', 'WebP', 'webp'],
  ['avif', 'AVIF', 'avif'], ['tiff', 'TIFF', 'tif'], ['gif', 'GIF', 'gif'], ['bmp', 'BMP', 'bmp'],
];
const OTHER_FORMATS = [
  ['ico', 'Ikona Windows (ICO)', 'ico'], ['jxl', 'JPEG XL', 'jxl'],
  ['jp2', 'JPEG 2000', 'jp2'], ['tga', 'Targa (TGA)', 'tga'], ['qoi', 'QOI', 'qoi'],
];
const FORMATS = [...COMMON_FORMATS, ...OTHER_FORMATS];
const LOSSY_FORMATS = new Set(['jpeg', 'webp', 'avif', 'jxl', 'jp2']);
const HIGH_DEPTH_FORMATS = new Set(['png', 'tiff', 'jxl', 'jp2']);
const PALETTE_FORMATS = new Set(['png', 'gif']);
const METADATA_FORMATS = new Set(['jpeg', 'png', 'webp', 'avif', 'tiff', 'gif']);

const exportFields = `
  <fieldset class="operation-fields">
    <legend>Výstup</legend>
    <label>Formát <select name="format">
      ${buttonOptions(COMMON_FORMATS)}<optgroup label="Další formáty">${buttonOptions(OTHER_FORMATS)}</optgroup>
    </select></label>
    <label class="export-quality">Kvalita <input name="quality" type="number" min="1" max="100" value="90" required></label>
    <label>Barvy <select name="color">
      <option value="original">Původní</option><option value="rgb">RGB</option><option value="grayscale">Odstíny šedi</option>
    </select></label>
    <label class="export-depth">Bitová hloubka <select name="depth">
      <option value="original">Podle formátu a zdroje</option><option value="8">8 bitů na kanál</option>
      <option value="16">16 bitů na kanál</option><option value="4">4bitová paleta</option><option value="1">1bitová paleta</option>
    </select></label>
    <label class="export-palette" hidden>Počet barev v paletě <input name="palette" type="number" min="2" max="256" placeholder="Auto"></label>
    <label class="operation-check"><input name="keepMetadata" type="checkbox" checked> Zachovat podporovaná metadata</label>
    <p class="export-icon-note operation-note" hidden>Ikona může mít nejvýše 256 × 256 px.</p>
  </fieldset>`;

function resizeFields(single) {
  return `<fieldset class="operation-fields">
    <legend>Změna rozlišení v pixelech</legend>
    <label>Šířka <input name="width" type="number" min="1" max="${MAX_DIMENSION}" placeholder="Původní" inputmode="numeric"></label>
    <label>Výška <input name="height" type="number" min="1" max="${MAX_DIMENSION}" placeholder="Původní" inputmode="numeric"></label>
    ${single ? '<label class="operation-check"><input name="lockAspect" type="checkbox" checked> Zachovat poměr stran</label>' : ''}
  </fieldset>`;
}

const transformFields = `
  <fieldset class="operation-fields">
    <legend>Otočení a převrácení</legend>
    <label>Otočení <select name="rotate">
      <option value="0">Bez otočení</option><option value="90">90° vpravo</option>
      <option value="180">180°</option><option value="270">90° vlevo</option>
    </select></label>
    <label class="operation-check"><input name="flop" type="checkbox"> Zrcadlit vodorovně</label>
    <label class="operation-check"><input name="flip" type="checkbox"> Zrcadlit svisle</label>
  </fieldset>`;

function selectedFormat(name) {
  const ext = name.split('.').at(-1).toLowerCase();
  if (['jpe', 'jpeg', 'jfif'].includes(ext)) return 'jpeg';
  if (ext === 'tiff') return 'tiff';
  if (ext === 'dib') return 'bmp';
  return FORMATS.find((format) => format[2] === ext)?.[0] ?? 'png';
}

function suggestOutput(entry, format) {
  const extension = FORMATS.find(([value]) => value === format)[2];
  const safeName = entry.name.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*\p{Cc}]/gu, '_');
  const slash = Math.max(entry.path.lastIndexOf('\\'), entry.path.lastIndexOf('/'));
  return `${entry.path.slice(0, slash + 1)}${safeName || 'obrazek'}-upraveno.${extension}`;
}

function bindFormat(view) {
  const fields = view.form.elements;
  function update() {
    const format = fields.format.value;
    function visible(field, show) {
      field.closest('label').hidden = !show;
      field.disabled = !show;
    }
    visible(fields.quality, LOSSY_FORMATS.has(format));
    visible(fields.depth, HIGH_DEPTH_FORMATS.has(format));
    const indexed = fields.depth.value === '1' || fields.depth.value === '4';
    const canIndex = format === 'png';
    for (const option of fields.depth.options) {
      option.hidden = !canIndex && ['1', '4'].includes(option.value);
    }
    if (!canIndex && indexed) fields.depth.value = 'original';
    const forcedPalette = canIndex && ['1', '4', '16'].includes(fields.depth.value);
    visible(fields.palette, PALETTE_FORMATS.has(format) && !forcedPalette);
    visible(fields.keepMetadata, METADATA_FORMATS.has(format));
    fields.width.max = fields.height.max = format === 'ico' ? 256 : MAX_DIMENSION;
    view.content.querySelector('.export-icon-note').hidden = format !== 'ico';
  }
  fields.format.addEventListener('change', update);
  fields.depth.addEventListener('change', update);
  update();
}

function readExport(view) {
  const fields = view.form.elements;
  const options = { format: fields.format.value, color: fields.color.value,
    keepMetadata: !fields.keepMetadata.disabled && fields.keepMetadata.checked };
  for (const key of ['quality', 'width', 'height', 'palette']) {
    const field = fields[key];
    if (field && !field.disabled && field.value) options[key] = field.valueAsNumber;
  }
  if (!fields.depth.disabled && fields.depth.value !== 'original') options.depth = Number(fields.depth.value);
  if (fields.rotate) {
    options.rotate = Number(fields.rotate.value);
    options.flip = fields.flip.checked;
    options.flop = fields.flop.checked;
  }
  return options;
}

function bindAspect(fields, original, getCrop) {
  let drivingField = 'width';
  function sync() {
    const size = getCrop() || original();
    const driven = fields[drivingField === 'width' ? 'height' : 'width'];
    const entered = fields[drivingField].valueAsNumber;
    if (!fields.lockAspect.checked) return;
    if (!Number.isFinite(entered)) {
      driven.value = '';
      return;
    }
    if (!size || !size.width || !size.height || !Number.isFinite(size.width) || !Number.isFinite(size.height)) return;
    const quarterTurn = ['90', '270'].includes(fields.rotate.value);
    const ratio = quarterTurn ? size.height / size.width : size.width / size.height;
    const scale = drivingField === 'width' ? 1 / ratio : ratio;
    driven.value = Math.max(1, Math.round(entered * scale));
  }
  for (const key of ['width', 'height']) {
    fields[key].addEventListener('input', () => { drivingField = key; sync(); });
  }
  fields.lockAspect.addEventListener('change', sync);
  fields.rotate.addEventListener('change', sync);
  return {
    sync,
    constrain(options) {
      if (fields.lockAspect.checked) delete options[drivingField === 'width' ? 'height' : 'width'];
    },
  };
}

export function editImage({ api, entry, preview, status }) {
  const view = operationDialog('edit-dialog', 'Upravit a převést obrázek', `
    <p class="operation-file"></p>
    <label class="operation-check"><input name="cropEnabled" type="checkbox" disabled> Oříznout obrázek</label>
    <fieldset class="operation-crop" hidden disabled>
      <legend>Výřez v pixelech původního obrázku</legend>
      ${cropMarkup}
    </fieldset>
    <div class="operation-edit-grid">
      ${resizeFields(true)}${transformFields}${exportFields}
    </div>
    <p class="operation-frame-note" hidden>Do kopie se uloží první snímek nebo stránka.</p>`, 'Uložit kopii…');
  if (!view) return;
  view.dialog.classList.add('operation-wide');
  view.content.querySelector('.operation-file').textContent = entry.name;
  const fields = view.form.elements;
  fields.format.value = selectedFormat(entry.name);
  bindFormat(view);

  let source = null;
  const aspect = bindAspect(fields, () => source, () => crop.read());
  const crop = bindCrop(view.dialog, aspect.sync);
  function showPreview(result) {
    if (!view.dialog.open) return;
    source = result.info;
    crop.show(result);
    fields.cropEnabled.disabled = !source.width || !source.height;
    view.content.querySelector('.operation-frame-note').hidden = !((source.frames || source.pages) > 1);
  }
  if (preview?.entry?.id === entry.id && preview.result) showPreview(preview.result);
  else void api.preview(entry, { maxSize: 900 }).then(showPreview).catch(() => {
    if (view.dialog.open) view.message('Náhled se nepodařilo načíst. Převod lze přesto zkusit.', true);
  });

  view.form.addEventListener('submit', () => {
    const rect = crop.read();
    if (!crop.validate(rect)) {
      view.message('Výřez musí ležet celý uvnitř obrázku.', true);
      return;
    }
    const options = readExport(view);
    if (rect) options.crop = rect;
    aspect.constrain(options);
    void view.run(async () => {
      view.message('');
      const destination = await api.chooseOutput(suggestOutput(entry, options.format), options.format);
      if (!destination) return;
      view.message('Ukládá se kopie…');
      await api.exportImage(entry, destination, options);
      status(`Kopie uložena do ${destination}`);
      view.close();
    });
  });
}

export function batchConvert({ api, entries, status }) {
  const view = operationDialog('batch-dialog', 'Hromadný převod', `
    <p class="operation-file"></p>
    ${exportFields}${resizeFields(false)}
    <p class="operation-note">Převod používá první snímek nebo stránku. Obsazené názvy dostanou číselnou příponu.</p>
    <progress class="batch-progress" value="0" max="1" hidden aria-label="Průběh převodu"></progress>
    <ul class="batch-errors" hidden aria-label="Chyby převodu"></ul>`, 'Vybrat výstupní složku…');
  if (!view) return;
  view.content.querySelector('.operation-file').textContent = `Vybrané obrázky (${entries.length})`;
  bindFormat(view);
  const progress = view.content.querySelector('progress');
  const errors = view.content.querySelector('.batch-errors');
  const unsubscribe = api.onBatchProgress?.(({ completed, total }) => {
    progress.max = total;
    progress.value = completed;
    view.message(`Zpracováno ${completed} z ${total}.`);
  });
  view.dialog.addEventListener('close', () => unsubscribe?.(), { once: true });
  view.form.addEventListener('submit', () => {
    const options = readExport(view);
    void view.run(async () => {
      const directory = await api.chooseTarget('folder');
      if (!directory) return;
      errors.replaceChildren();
      errors.hidden = true;
      progress.hidden = false;
      progress.value = 0;
      progress.max = entries.length;
      view.message('Převod probíhá…');
      const response = await api.exportBatch(entries, directory, options);
      const results = Array.isArray(response) ? response : response.results;
      const failures = results.filter((result) => !result.ok);
      progress.value = entries.length;
      for (const failure of failures) {
        const item = document.createElement('li');
        item.textContent = `${failure.name} — ${failure.error}`;
        errors.append(item);
      }
      errors.hidden = failures.length === 0;
      const summary = `Uloženo ${results.length - failures.length} z ${results.length} do ${directory}.`;
      view.message(summary, failures.length > 0);
      status(summary, failures.length > 0);
      view.action.textContent = 'Převést znovu…';
    });
  });
}
