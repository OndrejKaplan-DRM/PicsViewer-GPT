/* Render preview bytes, center images, and zoom or pan without changing source pixels. */
import { decimal, element } from './panels.js';

const margin = 30;
const minScale = .01;
const maxScale = 16;

export function createViewport({ zoomChanged }) {
  const stage = element('preview-stage');
  const frame = element('preview-frame');
  const image = element('preview-image');
  const empty = element('preview-empty');
  let current = null;
  let url = null;
  let mode = 'fit';
  let scale = 1;
  let pan = null;
  let generation = 0;

  function actualDimensions() {
    return {
      width: Number(current?.result.info?.width) || image.naturalWidth || 1,
      height: Number(current?.result.info?.height) || image.naturalHeight || 1,
    };
  }

  function updateSize(anchor, previous) {
    if (!current) return;
    const { width, height } = actualDimensions();
    const availableWidth = Math.max(1, stage.clientWidth - margin);
    const availableHeight = Math.max(1, stage.clientHeight - margin);
    if (mode === 'fit') scale = Math.min(1, availableWidth / width, availableHeight / height);
    if (mode === 'actual') scale = 1;
    const displayWidth = Math.max(1, Math.round(width * scale));
    const displayHeight = Math.max(1, Math.round(height * scale));
    image.style.width = `${displayWidth}px`;
    image.style.height = `${displayHeight}px`;
    image.dataset.pixelated = String(scale >= 2 && current.entry.kind === 'image');
    frame.style.width = `${Math.max(stage.clientWidth, displayWidth + margin)}px`;
    frame.style.height = `${Math.max(stage.clientHeight, displayHeight + margin)}px`;
    const canPan = stage.scrollWidth > stage.clientWidth + 1 || stage.scrollHeight > stage.clientHeight + 1;
    stage.classList.toggle('is-draggable', canPan);
    if (mode === 'fit') {
      stage.scrollLeft = 0;
      stage.scrollTop = 0;
    } else if (anchor && previous) {
      stage.scrollLeft = image.offsetLeft + displayWidth * previous.x - anchor.x;
      stage.scrollTop = image.offsetTop + displayHeight * previous.y - anchor.y;
    }
    const percent = `${decimal.format(scale * 100)} %`;
    element('preview-zoom').textContent = percent;
    element('zoom-toggle').textContent = mode === 'fit' ? 'Přizpůsobit' : percent;
    element('zoom-toggle').setAttribute('aria-pressed', String(mode === 'actual'));
  }

  function anchorFrom(x, y) {
    return {
      x: (stage.scrollLeft + x - image.offsetLeft) / Math.max(1, image.offsetWidth),
      y: (stage.scrollTop + y - image.offsetTop) / Math.max(1, image.offsetHeight),
    };
  }

  function setZoom(nextMode, newScale, anchor = { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }) {
    if (!current) return;
    const previous = anchorFrom(anchor.x, anchor.y);
    mode = nextMode;
    if (mode === 'custom') scale = Math.min(maxScale, Math.max(minScale, newScale));
    updateSize(anchor, previous);
    zoomChanged(mode, scale);
  }

  function buttons(enabled) {
    for (const id of ['zoom-out', 'zoom-toggle', 'zoom-in']) element(id).disabled = !enabled;
  }

  function presentEmpty(title, detail, openVisible = false) {
    generation++;
    current = null;
    if (url) URL.revokeObjectURL(url);
    url = null;
    image.removeAttribute('src');
    image.alt = '';
    frame.hidden = true;
    empty.hidden = false;
    stage.classList.remove('is-draggable', 'is-panning');
    element('empty-title').textContent = title;
    element('empty-detail').textContent = detail;
    element('empty-open').hidden = !openVisible;
    for (const id of ['preview-format', 'preview-dimensions', 'preview-zoom']) element(id).textContent = '';
    buttons(false);
  }

  async function show(entry, result, { preserve = false, initial = 'fit' } = {}) {
    const expected = ++generation;
    const candidate = URL.createObjectURL(new Blob([result.bytes], { type: result.mime || 'image/png' }));
    const probe = new Image();
    probe.src = candidate;
    try {
      await probe.decode();
      if (generation !== expected) return false;
      const previousURL = url;
      current = { entry, result };
      url = candidate;
      image.src = candidate;
      image.alt = entry.name;
      frame.hidden = false;
      empty.hidden = true;
      if (!preserve) mode = initial;
      const info = result.info || {};
      element('preview-format').textContent = info.format || '';
      element('preview-dimensions').textContent = info.width && info.height ? `${info.width} × ${info.height} px` : '';
      buttons(true);
      updateSize();
      if (!preserve && mode !== 'fit') {
        stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
        stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2;
      }
      if (previousURL) URL.revokeObjectURL(previousURL);
      return true;
    } finally {
      if (url !== candidate) URL.revokeObjectURL(candidate);
    }
  }

  stage.addEventListener('wheel', (event) => {
    if (!current || event.shiftKey || !event.deltaY) return;
    event.preventDefault();
    const bounds = stage.getBoundingClientRect();
    const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    const multiplier = Math.exp(Math.max(-.55, Math.min(.55, -event.deltaY * (event.deltaMode ? .055 : .002))));
    setZoom('custom', scale * multiplier, point);
  }, { passive: false });

  stage.addEventListener('dblclick', (event) => {
    if (!current) return;
    const bounds = stage.getBoundingClientRect();
    setZoom(mode === 'fit' ? 'actual' : 'fit', undefined, { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
  });

  stage.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !stage.classList.contains('is-draggable')) return;
    pan = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop };
    stage.setPointerCapture(event.pointerId);
    stage.classList.add('is-panning');
  });
  stage.addEventListener('pointermove', (event) => {
    if (!pan || pan.pointerId !== event.pointerId) return;
    stage.scrollLeft = pan.left + pan.x - event.clientX;
    stage.scrollTop = pan.top + pan.y - event.clientY;
  });
  stage.addEventListener('lostpointercapture', () => {
    pan = null;
    stage.classList.remove('is-panning');
  });
  new ResizeObserver(() => updateSize()).observe(stage);

  return {
    show,
    empty: presentEmpty,
    current: () => current,
    scale: () => scale,
    mode: () => mode,
    setMode: (nextMode) => setZoom(nextMode),
    zoomIn: () => setZoom('custom', scale * 1.25),
    zoomOut: () => setZoom('custom', scale / 1.25),
    toggle: () => setZoom(mode === 'fit' ? 'actual' : 'fit'),
  };
}
