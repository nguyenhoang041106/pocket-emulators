import { $, make, press } from './page.js';

const ROWS = 15; // in the list of the program
const BEFORE = 4; // of them before the place that is followed
const TURN = 3; // instructions for one turn of the wheel
const BYTES = 128; // in the view of the memory

const hex = (value, digits = 4) => value.toString(16).toUpperCase().padStart(digits, '0');

/**
 * The side that shows what goes on inside the machine. `get` gives the session,
 * and `changed` is called after a change by hand. What there is to see on a machine
 * is told by the `inside` of its kind, see inside-chip8.js.
 */
export function createDebugger({ get, changed }) {
  let top = null, follow = true; // the first place in the list
  let memoryAt = 0, followMemory = true;
  let before = [], stamp = ''; // what was shown last
  let inside = null, boxes = [], facts = [];
  const begun = new Set();

  /** A value of the machine, in hexadecimal, that can be changed. */
  function box(parent, value) {
    const { label, digits } = value;
    const input = make('input', { maxLength: digits, spellcheck: false, 'aria-label': label });
    const name = make('span', {}, label), row = make('label', { className: `value${digits === 4 ? ' wide' : ''}` }, name, input);
    input.addEventListener('change', () => {
      const { player } = get();
      if (/^[\da-f]+$/i.test(input.value.trim())) {
        value.write(player.machine, parseInt(input.value, 16));
        player.history.mark();
      }
      changed();
    });
    input.addEventListener('focus', () => input.select());
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    parent.append(row);
    return { ...value, row, name, input };
  }
  /** Makes the view for another kind of machine. */
  function build(next) {
    inside = next;
    $('registers').replaceChildren();
    $('values').replaceChildren();
    boxes = [...inside.registers.map((value) => box($('registers'), value)), ...inside.values.map((value) => box($('values'), value))];
    facts = Object.entries(inside.facts).map(([label, read]) => {
      const shown = make('b'), row = make('div', { className: 'value' }, make('span', {}, label), shown);
      $('values').append(row);
      return { read, shown, row };
    });
    $('follow-i').textContent = `Follow ${inside.followed}`;
    if (begun.has(inside)) return;
    begun.add(inside);
    inside.begin?.({ goTo: showMemoryAt, again: () => show(true) });
  }
  function showMemoryAt(at) {
    memoryAt = at;
    followMemory = false;
    show(true);
  }

  const address = (text) => (/^(0x)?[\da-f]{1,4}$/i.test(text) ? parseInt(text.replace(/^0x/i, ''), 16) : null);
  function goTo(input, use) {
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const wanted = input.value.trim();
      const place = [...get().names ?? []].find(([, name]) => name === wanted)?.[0] ?? inside.ports?.get(wanted.toUpperCase()) ?? address(wanted);
      if (place !== null) { input.value = ''; use(place); }
    });
  }
  goTo($('list-at'), (at) => { top = at; follow = false; show(true); });
  goTo($('memory-at'), showMemoryAt);
  $('follow').addEventListener('click', () => { follow = !follow; show(true); });
  $('follow-i').addEventListener('click', () => { followMemory = !followMemory; show(true); });
  $('listing').addEventListener('wheel', (e) => {
    e.preventDefault();
    follow = false;
    const isDown = e.deltaY > 0, rows = inside.list(get(), top ?? 0, isDown ? 0 : TURN, isDown ? TURN + 1 : 1);
    top = (isDown ? rows.at(-1) : rows[0])?.at ?? top;
    show(true);
  }, { passive: false });

  function showList(session) {
    const { machine, breakpoints } = session.player, pc = inside.pc(machine);
    let rows = top === null ? [] : inside.list(session, top, 0, ROWS);
    if (follow && !rows.slice(0, -3).some(({ at }) => at === pc)) {
      rows = inside.list(session, pc, BEFORE, ROWS - BEFORE);
      top = rows[0]?.at ?? 0;
    }
    $('listing').replaceChildren(...rows.flatMap(({ at, place, name, text, known, bytes }) => [
      ...(name ? [make('div', { className: 'name' }, `${name}:`)] : []),
      make('button', {
        type: 'button', className: [at === pc && 'now', breakpoints.has(place) && 'stop', !known && 'unknown'].filter(Boolean).join(' '),
        'aria-pressed': String(breakpoints.has(place)), 'data-at': String(at), 'data-place': String(place),
      }, make('span', {}, hex(at)), make('span', {}, bytes), make('span', {}, text)),
    ]));
  }
  $('listing').addEventListener('click', (e) => {
    const row = e.target.closest('button');
    if (!row) return;
    const place = Number(row.dataset.place), { breakpoints } = get().player;
    if (!breakpoints.delete(place)) breakpoints.add(place);
    show(true);
    $('listing').querySelector(`[data-at="${row.dataset.at}"]`)?.focus();
  });

  function showMemory(machine) {
    const followed = inside.follow(machine), from = Math.min((followMemory ? followed : memoryAt) & ~7, inside.size(machine) - BYTES);
    const lines = [];
    for (let row = from; row < from + BYTES; row += 16) {
      lines.push(make('i', {}, `${hex(row)}  `));
      for (let at = row; at < row + 16; at++) {
        const byte = hex(inside.read(machine, at), 2);
        lines.push(at === followed ? make('b', {}, byte) : byte, at % 8 === 7 && at < row + 15 ? '  ' : ' ');
      }
      lines.push('\n');
    }
    $('dump').replaceChildren(...lines);
    const start = followMemory ? followed : from, context = $('tile').getContext('2d'), image = context.createImageData(8, 16);
    inside.draw(image.data, (offset) => inside.read(machine, start + offset));
    context.putImageData(image, 0, 0);
  }

  /** Shows the machine as it is now, if anything is new. */
  function show(always = false) {
    const session = get();
    $('debugger-empty').hidden = !!session;
    $('debugger-tools').hidden = !session;
    if (!session) return;
    if (session.kind.inside !== inside) build(session.kind.inside);
    const { player } = session, { machine } = player, still = !player.playing;
    const now = `${session.number} ${player.course.time} ${still}`;
    if (now === stamp && !always) return;
    if (now !== stamp && !still) before = [];
    const shown = boxes.map(({ read }) => read(machine));
    boxes.forEach(({ row, name, input, digits, label, called }, at) => {
      if (document.activeElement !== input || !still) input.value = hex(shown[at], digits);
      input.disabled = !still;
      if (now !== stamp) row.className = `${row.className.replace(' new', '')}${still && at in before && before[at] !== shown[at] ? ' new' : ''}`;
      const text = `${label}${called?.(session) ? ` ${called(session)}` : ''}`;
      if (name.textContent !== text) { name.textContent = text; name.title = text; }
    });
    before = shown;
    stamp = now;
    for (const { read, shown: element, row } of facts) {
      const fact = read(player), { value, about } = typeof fact === 'object' ? fact : { value: fact, about: '' };
      element.textContent = value;
      row.title = about;
    }
    press($('follow'), follow);
    press($('follow-i'), followMemory);
    showList(session);
    showMemory(machine);
    inside.more?.(session);
  }
  return {
    show,
    /** For another program. */
    reset() {
      top = null;
      follow = followMemory = true;
      before = [];
      stamp = '';
      get().kind.inside.reset?.();
    },
    /** After a step the place it came to has to be seen. */
    look() { follow = true; },
  };
}
