import { hex } from '../chip8/chip8.js';
import { listing } from '../chip8/listing.js';
import { $, make, press } from './page.js';
import { parts } from './picture.js';

const ROWS = 15; // in the list of the program
const BYTES = 128; // in the view of the memory
const registers = Array.from({ length: 16 }, (_, at) => at);

/** The side that shows what goes on inside the machine. `get` gives the session, and `changed` is called after a change by hand. */
export function createDebugger({ get, changed }) {
  let top = null, follow = true; // the first place in the list
  let memoryAt = 0, followI = true;
  let before = {}, stamp = ''; // what was shown last

  const boxes = new Map();
  function box(parent, key, label, digits, wide = false) {
    const input = make('input', { maxLength: digits, spellcheck: false, 'aria-label': label });
    const name = make('span', {}, label), row = make('label', { className: `value${wide ? ' wide' : ''}` }, name, input);
    input.addEventListener('change', () => {
      const { machine } = get().player, value = parseInt(input.value, 16);
      if (/^[\da-f]+$/i.test(input.value.trim())) {
        if (typeof key === 'number') machine.v[key] = value; else machine[key] = Math.min(value, key === 'pc' || key === 'i' ? machine.last : 255);
        get().player.history.mark();
      }
      changed();
    });
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    parent.append(row);
    boxes.set(key, { row, name, input, digits });
  }
  for (const at of registers) box($('registers'), at, `V${hex(at, 1)}`, 2);
  for (const [key, label, digits] of [['pc', 'PC', 4], ['i', 'I', 4], ['delay', 'DT', 2], ['sound', 'ST', 2]]) box($('values'), key, label, digits, digits === 4);
  const facts = Object.fromEntries(['Frame', 'Step', 'Calls'].map((label) => {
    const value = make('b');
    $('values').append(make('div', { className: 'value' }, make('span', {}, label), value));
    return [label, value];
  }));

  const address = (text) => (/^(0x)?[\da-f]{1,4}$/i.test(text) ? parseInt(text.replace(/^0x/i, ''), 16) : null);
  function goTo(input, use) {
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const wanted = input.value.trim();
      const place = [...get().names ?? []].find(([, name]) => name === wanted)?.[0] ?? address(wanted);
      if (place !== null) { use(place); input.value = ''; show(true); }
    });
  }
  goTo($('list-at'), (at) => { top = at; follow = false; });
  goTo($('memory-at'), (at) => { memoryAt = at; followI = false; });
  $('follow').addEventListener('click', () => { follow = !follow; show(true); });
  $('follow-i').addEventListener('click', () => { followI = !followI; show(true); });
  $('listing').addEventListener('wheel', (e) => {
    follow = false;
    top = Math.max(0, (top ?? 0) + Math.sign(e.deltaY) * 6);
    e.preventDefault();
    show(true);
  }, { passive: false });

  function showList({ player, names }) {
    const { machine, breakpoints } = player;
    let rows = top === null ? [] : listing(machine, top, 0, ROWS, names);
    if (follow && !rows.slice(0, -3).some(({ at }) => at === machine.pc)) {
      rows = listing(machine, machine.pc, 4, ROWS - 4, names);
      top = rows[0]?.at ?? 0;
    }
    $('listing').replaceChildren(...rows.flatMap(({ at, name, text, known, bytes }) => [
      ...(name ? [make('div', { className: 'name' }, `${name}:`)] : []),
      make('button', {
        type: 'button', className: [at === machine.pc && 'now', breakpoints.has(at) && 'stop', !known && 'unknown'].filter(Boolean).join(' '),
        'aria-pressed': String(breakpoints.has(at)), 'data-at': String(at),
      }, make('span', {}, hex(at)), make('span', {}, bytes), make('span', {}, text)),
    ]));
  }
  $('listing').addEventListener('click', (e) => {
    const row = e.target.closest('button');
    if (!row) return;
    const at = Number(row.dataset.at), { breakpoints } = get().player;
    if (!breakpoints.delete(at)) breakpoints.add(at);
    show(true);
    $('listing').querySelector(`[data-at="${at}"]`)?.focus();
  });

  function showMemory({ memory, i }) {
    const from = Math.min(followI ? i & ~7 : memoryAt & ~7, memory.length - BYTES);
    const lines = [];
    for (let row = from; row < from + BYTES; row += 16) {
      lines.push(make('i', {}, `${hex(row)}  `));
      for (let at = row; at < row + 16; at++) lines.push(at === i ? make('b', {}, hex(memory[at], 2)) : hex(memory[at], 2), at % 8 === 7 && at < row + 15 ? '  ' : ' ');
      lines.push('\n');
    }
    $('dump').replaceChildren(...lines);
    const start = followI ? i : from, context = $('tile').getContext('2d'), image = context.createImageData(8, 16);
    const [red, green, blue] = parts('#ffb454');
    for (let dot = 0; dot < 128; dot++) if (memory[(start + (dot >> 3)) % memory.length] >> 7 - (dot & 7) & 1) image.data.set([red, green, blue, 255], dot * 4);
    context.putImageData(image, 0, 0);
  }

  /** Shows the machine as it is now, if anything is new. */
  function show(always = false) {
    const session = get();
    $('debugger-empty').hidden = !!session;
    $('debugger-tools').hidden = !session;
    if (!session) return;
    const { player } = session, { machine } = player, still = !player.playing;
    const now = `${session.number} ${machine.time} ${still}`;
    if (now === stamp && !always) return;
    if (now !== stamp && !still) before = {};
    const shown = {};
    for (const [key, { row, name, input, digits }] of boxes) {
      const value = typeof key === 'number' ? machine.v[key] : machine[key];
      shown[key] = value;
      if (document.activeElement !== input || !still) input.value = hex(value, digits);
      input.disabled = !still;
      if (now !== stamp) row.className = `${row.className.replace(' new', '')}${still && key in before && before[key] !== value ? ' new' : ''}`;
      if (typeof key !== 'number') continue;
      const label = `V${hex(key, 1)}${session.registers?.has(key) ? ` ${session.registers.get(key)}` : ''}`;
      if (name.textContent !== label) { name.textContent = label; name.title = label; }
    }
    before = shown;
    stamp = now;
    facts.Frame.textContent = machine.frame;
    facts.Step.textContent = machine.time;
    facts.Calls.textContent = machine.sp;
    facts.Calls.parentElement.title = [...machine.stack.subarray(0, machine.sp)].map((at) => hex(at)).join(' ');
    press($('follow'), follow);
    press($('follow-i'), followI);
    showList(session);
    showMemory(machine);
  }
  return {
    show,
    /** For another program. */
    reset() { top = null; follow = followI = true; before = {}; stamp = ''; },
    /** After a step the place it came to has to be seen. */
    look() { follow = true; },
  };
}
