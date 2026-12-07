// Společná obsluha modálních nástrojů a jejich zpětné vazby.
export function operationDialog(id, title, body, actionLabel) {
  if (document.querySelector('dialog[open]')) return null;

  const dialog = document.createElement('dialog');
  dialog.className = 'operation-dialog';
  dialog.id = id;
  dialog.setAttribute('aria-labelledby', `${id}-title`);
  dialog.innerHTML = `
    <form method="dialog" class="operation-form">
      <h2 id="${id}-title">${title}</h2>
      <div class="operation-body">${body}</div>
      <p class="operation-feedback" role="status" aria-live="polite" hidden></p>
      <footer class="operation-buttons">
        <button type="button" class="operation-cancel">${actionLabel ? 'Zavřít' : 'Hotovo'}</button>
        ${actionLabel ? `<button type="submit" class="operation-action">${actionLabel}</button>` : ''}
      </footer>
    </form>`;

  const form = dialog.querySelector('form');
  const content = dialog.querySelector('.operation-body');
  const feedback = dialog.querySelector('.operation-feedback');
  const cancel = dialog.querySelector('.operation-cancel');
  const action = dialog.querySelector('.operation-action');
  let busy = false;

  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => {
    if (busy) event.preventDefault();
  });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  form.addEventListener('submit', (event) => event.preventDefault());
  document.body.append(dialog);
  dialog.showModal();

  return {
    dialog, form, content, action,
    message(text, isError = false) {
      feedback.textContent = text;
      feedback.hidden = !text;
      feedback.classList.toggle('operation-error', isError);
    },
    close() { dialog.close(); },
    async run(work) {
      if (busy) return;
      busy = true;
      dialog.setAttribute('aria-busy', 'true');
      content.inert = true;
      cancel.disabled = true;
      if (action) action.disabled = true;
      try {
        await work();
      } catch (error) {
        this.message(error?.message || String(error), true);
      } finally {
        busy = false;
        dialog.removeAttribute('aria-busy');
        content.inert = false;
        cancel.disabled = false;
        if (action) action.disabled = false;
      }
    },
  };
}

export function previewUrl(result) {
  return URL.createObjectURL(new Blob([result.bytes], { type: result.mime }));
}

export function buttonOptions(options) {
  return options.map(([value, name]) => `<option value="${value}">${name}</option>`).join('');
}
