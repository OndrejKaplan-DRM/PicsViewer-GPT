// Převod souřadnic tahu v náhledu na pixely orientovaného zdroje.
import { previewUrl } from './operation-dialog.js';

export const cropMarkup = `
  <div class="crop-preview" hidden>
    <div class="crop-image-wrap">
      <img class="crop-image" alt="Náhled pro výběr výřezu" draggable="false">
      <div class="crop-frame" hidden></div>
    </div>
  </div>
  <p class="crop-placeholder" hidden>Náhled pro tažení se nepodařilo načíst. Výřez lze zadat čísly.</p>
  <div class="operation-crop-fields">
    <label>X <input name="cropX" type="number" min="0" step="1" inputmode="numeric"></label>
    <label>Y <input name="cropY" type="number" min="0" step="1" inputmode="numeric"></label>
    <label>Šířka <input name="cropWidth" type="number" min="1" step="1" inputmode="numeric"></label>
    <label>Výška <input name="cropHeight" type="number" min="1" step="1" inputmode="numeric"></label>
  </div>`;

function clamp(value, max) {
  return Math.max(0, Math.min(max, value));
}

export function bindCrop(dialog, onChange) {
  const form = dialog.querySelector('form');
  const toggle = form.elements.cropEnabled;
  const cropSet = dialog.querySelector('.operation-crop');
  const preview = cropSet.querySelector('.crop-preview');
  const image = preview.querySelector('img');
  const frame = preview.querySelector('.crop-frame');
  const placeholder = cropSet.querySelector('.crop-placeholder');
  const fields = {
    x: form.elements.cropX, y: form.elements.cropY,
    width: form.elements.cropWidth, height: form.elements.cropHeight,
  };
  let source = null;
  let url = null;
  let start = null;

  function write(rect) {
    for (const [key, field] of Object.entries(fields)) field.value = rect[key];
  }

  function read() {
    if (!toggle.checked) return null;
    return Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.valueAsNumber]));
  }

  function update() {
    cropSet.hidden = !toggle.checked;
    cropSet.disabled = !toggle.checked;
    const rect = read();
    frame.hidden = !source || !rect || Object.values(rect).some((value) => !Number.isInteger(value));
    if (!frame.hidden) {
      frame.style.left = `${100 * rect.x / source.width}%`;
      frame.style.top = `${100 * rect.y / source.height}%`;
      frame.style.width = `${100 * Math.min(rect.width, source.width - rect.x) / source.width}%`;
      frame.style.height = `${100 * Math.min(rect.height, source.height - rect.y) / source.height}%`;
    }
    onChange();
  }

  function imagePoint(event) {
    const bounds = image.getBoundingClientRect();
    return {
      x: clamp(Math.round(source.width * (event.clientX - bounds.left) / bounds.width), source.width),
      y: clamp(Math.round(source.height * (event.clientY - bounds.top) / bounds.height), source.height),
    };
  }

  image.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !source || start) return;
    image.setPointerCapture(event.pointerId);
    const point = imagePoint(event);
    start = { id: event.pointerId, x: Math.min(source.width - 1, point.x), y: Math.min(source.height - 1, point.y) };
  });
  image.addEventListener('pointermove', (event) => {
    if (start?.id !== event.pointerId) return;
    const end = imagePoint(event);
    write({ x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
      width: Math.max(1, Math.abs(start.x - end.x)), height: Math.max(1, Math.abs(start.y - end.y)) });
    update();
  });
  const finish = (event) => {
    if (start?.id === event.pointerId) start = null;
  };
  image.addEventListener('pointerup', finish);
  image.addEventListener('pointercancel', finish);
  image.addEventListener('lostpointercapture', finish);
  image.addEventListener('error', () => {
    preview.hidden = true;
    placeholder.hidden = false;
  });
  toggle.addEventListener('change', update);
  for (const field of Object.values(fields)) field.addEventListener('input', update);
  dialog.addEventListener('close', () => { if (url) URL.revokeObjectURL(url); }, { once: true });

  return {
    read,
    validate(rect) {
      return !rect || (source && Object.values(rect).every(Number.isInteger)
        && rect.x >= 0 && rect.y >= 0 && rect.width >= 1 && rect.height >= 1
        && rect.x + rect.width <= source.width && rect.y + rect.height <= source.height);
    },
    show(result) {
      const { width, height } = result.info;
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return;
      source = { width, height };
      fields.x.max = width - 1;
      fields.y.max = height - 1;
      fields.width.max = width;
      fields.height.max = height;
      write({ x: 0, y: 0, width, height });
      if (url) URL.revokeObjectURL(url);
      url = previewUrl(result);
      image.src = url;
      preview.hidden = false;
      update();
    },
  };
}
