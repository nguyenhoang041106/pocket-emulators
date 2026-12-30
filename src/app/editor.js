import { assemble } from '../chip8/assembler.js';
import { colourise } from './colourise.js';
import { $, make, tell } from './page.js';

const LINE = 20; // pixels, as in the style
const REST = 250; // milliseconds without typing before the text is looked at

const EMPTY = `; What it does

start:    CLS
          LD   V0, 28          ; where to draw
          LD   V1, 12

again:    LD   V2, K           ; wait for a key
          LD   F, V2
          CLS
          DRW  V0, V1, 5
          JP   again
`;

/** The side for writing programs. `run` gets { name, source, built }, `edited` is called when the text has to be kept. */
export function createEditor({ run, edited }) {
  const source = $('source'), title = $('title');
  let built = null, waits = 0, shown = 0; // how many lines have a number

  function numbers() {
    const count = source.value.split('\n').length, wrong = new Set(built?.errors.map(({ line }) => line));
    $('lines').replaceChildren(...Array.from({ length: count }, (_, at) => (wrong.has(at + 1) ? make('b', {}, `${at + 1}\n`) : `${at + 1}\n`)));
    shown = count;
  }
  function paint() {
    $('colour').innerHTML = `${colourise(source.value)}\n`; // colourise makes the text safe
    $('here').hidden = true;
  }
  function build() {
    clearTimeout(waits);
    waits = 0;
    built = assemble(source.value);
    numbers();
    const { errors, bytes } = built;
    tell('built', errors.length ? `${errors.length === 1 ? 'One mistake' : `${errors.length} mistakes`}` : `${bytes.length} bytes, ready to run`);
    $('mistakes').replaceChildren(...errors.map(({ line, message }) => make('li', {}, make('button', { type: 'button', onclick: () => goToLine(line) }, `Line ${line}: ${message}`))));
    $('mistakes').hidden = !errors.length;
    $('run').disabled = $('export-program').disabled = errors.length > 0 || !bytes.length;
    return built;
  }
  function goToLine(line) {
    const lines = source.value.split('\n'), from = lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
    source.focus();
    source.setSelectionRange(from, from + lines[line - 1].length);
    reveal(line);
  }
  function reveal(line) {
    const paper = $('paper'), y = (line - 1) * LINE;
    if (y < paper.scrollTop + LINE || y > paper.scrollTop + paper.clientHeight - 3 * LINE) paper.scrollTop = y - paper.clientHeight / 2;
  }

  source.addEventListener('input', () => {
    paint();
    if (source.value.split('\n').length !== shown) numbers();
    clearTimeout(waits);
    waits = setTimeout(() => { build(); edited(); }, REST);
  });
  title.addEventListener('change', edited);
  source.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); start(); }
    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey) { // Shift and Tab still leaves the text
      e.preventDefault();
      const column = source.selectionStart - source.value.lastIndexOf('\n', source.selectionStart - 1) - 1;
      type(' '.repeat(5 - column % 5));
    }
  });
  /** Puts text in as if it were typed, so that the browser can take it back. */
  function type(text) {
    if (document.execCommand?.('insertText', false, text)) return;
    source.setRangeText(text, source.selectionStart, source.selectionEnd, 'end');
    source.dispatchEvent(new Event('input'));
  }
  function start() {
    build();
    if (!$('run').disabled) run({ name: name(), source: source.value, built });
  }
  $('run').addEventListener('click', start);
  const name = () => title.value.trim() || 'My program';

  function set(text) {
    title.value = text.name;
    source.value = text.source;
    paint();
    build();
    $('paper').scrollTop = $('paper').scrollLeft = 0;
    source.setSelectionRange(0, 0);
  }
  set({ name: 'My program', source: EMPTY });
  return {
    set,
    get: () => ({ name: name(), source: source.value }),
    empty: { name: 'My program', source: EMPTY },
    build,
    /** Marks the line where the program is, or none. */
    mark(line) {
      const { hidden, style } = $('here'), top = `${10 + (line - 1) * LINE}px`;
      if (line ? !hidden && style.top === top : hidden) return;
      $('here').hidden = !line;
      if (line) { style.top = top; reveal(line); }
    },
  };
}
