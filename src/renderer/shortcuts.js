/* Shared shortcut labels and the keyboard dispatch rules used by the viewer. */
const navigation = [
  [['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'], '', 'move', 'Šipky', 'Procházet položky (Shift rozšiřuje výběr)'],
  [['PageUp', 'PageDown'], '', 'page', 'PgUp / PgDn', 'Přejít o nastavený počet položek'],
  [['Home', 'End'], '', 'edge', 'Home / End', 'Přejít na první nebo poslední položku'],
  [['Enter'], '', 'open-active', 'Enter', 'Vstoupit do složky nebo ZIP, zvětšit náhled'],
  [['Insert'], '', 'mark-active', 'Insert', 'Označit nebo odznačit aktuální položku'],
  [['a'], 'Ctrl', 'select-all', 'Ctrl+A', 'Označit všechny zobrazené položky'],
];

const global = [
  [['o'], 'Ctrl', 'open-file', 'Ctrl+O', 'Otevřít soubor'],
  [['o'], 'Ctrl+Shift', 'open-folder', 'Ctrl+Shift+O', 'Otevřít složku'],
  [['l'], 'Ctrl', 'address', 'Ctrl+L', 'Zadat cestu'],
  [['f'], 'Ctrl', 'filter', 'Ctrl+F', 'Filtrovat názvy'],
  [['d'], 'Ctrl', 'toggle-favorite', 'Ctrl+D', 'Uložit nebo odebrat oblíbenou cestu'],
  [['ArrowUp'], 'Alt', 'parent', 'Alt+↑', 'Přejít do nadřazené složky'],
  [['ArrowLeft'], 'Alt', 'back', 'Alt+←', 'Přejít zpět v historii složek'],
  [['ArrowRight'], 'Alt', 'forward', 'Alt+→', 'Přejít vpřed v historii složek'],
  [['F5'], '', 'reload', 'F5', 'Obnovit seznam souborů'],
  [['1'], 'Ctrl', 'sidebar', 'Ctrl+1', 'Zobrazit nebo skrýt seznam souborů'],
  [['2'], 'Ctrl', 'inspector', 'Ctrl+2', 'Zobrazit nebo skrýt technické údaje'],
  [['e'], 'Ctrl', 'edit', 'Ctrl+E', 'Upravit obrázek'],
  [['b'], 'Ctrl', 'batch', 'Ctrl+B', 'Převést vybrané obrázky'],
  [['p'], 'Ctrl', 'print', 'Ctrl+P', 'Vytisknout náhled'],
  [['F1'], '', 'help', 'F1', 'Klávesové zkratky'],
  [['F10'], '', 'settings', 'F10', 'Otevřít nastavení'],
  [['F11'], '', 'fullscreen', 'F11', 'Přepnout na celou obrazovku'],
];

const zoom = [
  [[' '], '', 'zoom-toggle', 'Mezerník', 'Přepnout přizpůsobení a skutečnou velikost 100 %'],
  [['+', '=', 'Add'], '', 'zoom-in', '+', 'Zvětšit náhled'],
  [['-', 'Subtract'], '', 'zoom-out', '−', 'Zmenšit náhled'],
];

export const KEY_HELP = [...navigation, ...global, ...zoom].map(([, , , keys, label]) => [keys, label]).concat([
  ['Kolečko myši', 'Zvětšovat a zmenšovat pod kurzorem'],
  ['Tažení myší', 'Posunout zvětšený náhled'],
  ['Ctrl+klik / Shift+klik', 'Přidat položku do výběru / vybrat souvislý rozsah'],
  ['Esc', 'Zavřít dialog, nabídku nebo celou obrazovku'],
]);

function modifier(event, ignoreShift = false) {
  return [
    event.ctrlKey || event.metaKey ? 'Ctrl' : '',
    event.altKey ? 'Alt' : '',
    event.shiftKey && !ignoreShift ? 'Shift' : '',
  ].filter(Boolean).join('+');
}

export function installKeyboard(commands) {
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') {
      const openMenu = document.querySelector('details.menu[open]');
      if (openMenu) {
        openMenu.open = false;
        openMenu.querySelector('summary').focus();
        event.preventDefault();
      } else if (commands.escape()) {
        event.preventDefault();
      }
      return;
    }
    const key = event.key.length === 1 ? event.key.toLocaleLowerCase('en') : event.key;
    const matches = (entry, ignoreShift = false) => entry[0].includes(key) && entry[1] === modifier(event, ignoreShift);
    let command = global.find((item) => matches(item));
    const input = event.target.closest('input, textarea, select, [contenteditable="true"]');
    const control = event.target.closest('button, summary');
    const menu = event.target.closest('details.menu[open]');
    if (!command && !input && !menu) {
      command = navigation.find((item) => matches(item, item[2] !== 'select-all'));
      if (command?.[2] === 'open-active' && control) command = undefined;
      if (!command && !(key === ' ' && control)) command = zoom.find((item) => matches(item, key === '+'));
    }
    if (!command) return;
    const singleShot = !['move', 'page', 'zoom-in', 'zoom-out'].includes(command[2]);
    event.preventDefault();
    if (!event.repeat || !singleShot) commands[command[2]]?.(event);
  });
}
