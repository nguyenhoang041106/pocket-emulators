import { LEVELS, MACHINES } from './machines.js';

const START = 0x200;
const { superchip: SUPER, xochip: XO } = LEVELS;

/** A mistake in the source text. */
class Mistake extends Error {}
const fail = (message) => { throw new Mistake(message); };

// What an operand can be: Vx, a word with a meaning, a range of registers, or something to work out.
const r = { kind: 'register' }, range = { kind: 'range' }, long = { kind: 'long' };
const number = (from, to) => ({ kind: 'number', from, to });
const byte = number(-128, 255), nibble = number(0, 15), address = number(0, 0xfff);
const word = (name) => ({ kind: 'word', name });

/** Every way to write every instruction: the operands, the code for their values, and the first machine that has it. */
const FORMS = {
  CLS: [[[], () => 0x00e0]],
  RET: [[[], () => 0x00ee]],
  SYS: [[[address], (a) => a]],
  SCD: [[[nibble], (n) => 0x00c0 | n, SUPER]],
  SCU: [[[nibble], (n) => 0x00d0 | n, XO]],
  SCR: [[[], () => 0x00fb, SUPER]],
  SCL: [[[], () => 0x00fc, SUPER]],
  EXIT: [[[], () => 0x00fd, SUPER]],
  LOW: [[[], () => 0x00fe, SUPER]],
  HIGH: [[[], () => 0x00ff, SUPER]],
  JP: [
    [[address], (a) => 0x1000 | a],
    [[r, address], (x, a) => (x === 0 || x === a >> 8 ? 0xb000 | a : fail(`JP with V${x.toString(16).toUpperCase()} can only reach places that begin with 0x${x.toString(16).toUpperCase()}.`))],
  ],
  CALL: [[[address], (a) => 0x2000 | a]],
  SE: [[[r, r], (x, y) => 0x5000 | x << 8 | y << 4], [[r, byte], (x, b) => 0x3000 | x << 8 | b & 255]],
  SNE: [[[r, r], (x, y) => 0x9000 | x << 8 | y << 4], [[r, byte], (x, b) => 0x4000 | x << 8 | b & 255]],
  SAVE: [[[range], ([x, y]) => 0x5002 | x << 8 | y << 4, XO]],
  LOAD: [[[range], ([x, y]) => 0x5003 | x << 8 | y << 4, XO]],
  LD: [
    [[r, r], (x, y) => 0x8000 | x << 8 | y << 4],
    [[word('I'), long], (_, a) => [0xf000, a], XO, 'LONG'],
    [[word('I'), address], (_, a) => 0xa000 | a],
    [[r, word('DT')], (x) => 0xf007 | x << 8],
    [[r, word('K')], (x) => 0xf00a | x << 8],
    [[word('DT'), r], (_, x) => 0xf015 | x << 8],
    [[word('ST'), r], (_, x) => 0xf018 | x << 8],
    [[word('F'), r], (_, x) => 0xf029 | x << 8],
    [[word('HF'), r], (_, x) => 0xf030 | x << 8, SUPER, 'LD HF'],
    [[word('B'), r], (_, x) => 0xf033 | x << 8],
    [[word('[I]'), r], (_, x) => 0xf055 | x << 8],
    [[r, word('[I]')], (x) => 0xf065 | x << 8],
    [[word('R'), r], (_, x) => 0xf075 | x << 8, SUPER, 'LD R'],
    [[r, word('R')], (x) => 0xf085 | x << 8, SUPER, 'LD R'],
    [[r, byte], (x, b) => 0x6000 | x << 8 | b & 255],
  ],
  ADD: [[[word('I'), r], (_, x) => 0xf01e | x << 8], [[r, r], (x, y) => 0x8004 | x << 8 | y << 4], [[r, byte], (x, b) => 0x7000 | x << 8 | b & 255]],
  ...Object.fromEntries(Object.entries({ OR: 1, AND: 2, XOR: 3, SUB: 5, SUBN: 7 }).map(([name, n]) => [name, [[[r, r], (x, y) => 0x8000 | x << 8 | y << 4 | n]]])),
  ...Object.fromEntries(Object.entries({ SHR: 6, SHL: 14 }).map(([name, n]) => [name, [[[r, r], (x, y) => 0x8000 | x << 8 | y << 4 | n], [[r], (x) => 0x8000 | x << 8 | x << 4 | n]]])),
  RND: [[[r, byte], (x, b) => 0xc000 | x << 8 | b & 255]],
  DRW: [[[r, r, nibble], (x, y, n) => 0xd000 | x << 8 | y << 4 | n]],
  SKP: [[[r], (x) => 0xe09e | x << 8]],
  SKNP: [[[r], (x) => 0xe0a1 | x << 8]],
  PLANE: [[[number(0, 3)], (n) => 0xf001 | n << 8, XO]],
  AUDIO: [[[], () => 0xf002, XO]],
  PITCH: [[[r], (x) => 0xf03a | x << 8, XO]],
};
export const INSTRUCTIONS = Object.keys(FORMS);
export const DIRECTIVES = ['DB', 'DW', 'DS', 'PIC', 'ORG', 'ALIGN', 'MACHINE', 'SPEED'];
const MEANINGS = new Set(['I', 'DT', 'ST', 'K', 'F', 'HF', 'B', 'R', 'LONG', 'HERE']);

const TOKEN = /\s*(?:(;.*)|"((?:[^"\\]|\\.)*)"|'(\\?.)'|%([.#]+)|(0x[\da-f]+|\$[\da-f]+|#[\da-f]+|0b[01]+|\d+)(?!\w)|(\.?[a-z_][\w]*)|(\[\s*i\s*\])|(<<|>>|[-+*/&|^~(),:=]))/iy;

function tokens(line) {
  const found = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < line.length) {
    const from = TOKEN.lastIndex, match = TOKEN.exec(line);
    if (!match) {
      const rest = line.slice(from).trim();
      if (!rest) break;
      fail(rest[0] === '"' || rest[0] === "'" ? 'A quotation mark is missing.' : `${rest.split(/\s/)[0]} is not understood here.`);
    }
    const [, comment, text, letter, dots, digits, name, square, sign] = match;
    if (comment !== undefined) break;
    if (text !== undefined) found.push({ text: text.replace(/\\(.)/g, '$1') });
    else if (letter !== undefined) found.push({ value: letter.at(-1).charCodeAt(0) });
    else if (dots) found.push({ dots });
    else if (digits) found.push({ value: Number(digits.replace(/^[$#]/, '0x')) });
    else if (name) found.push({ name });
    else found.push({ sign: square ? '[I]' : sign });
  }
  return found;
}

/** Splits a list of tokens at the commas that are not in brackets. */
function split(list) {
  if (!list.length) return [];
  const parts = [[]];
  let depth = 0;
  for (const token of list) {
    if (token.sign === '(') depth++;
    if (token.sign === ')') depth--;
    if (token.sign === ',' && depth === 0) parts.push([]); else parts.at(-1).push(token);
  }
  return parts;
}

const BINDS = [['|'], ['^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/']];
const WORK = {
  '|': (a, b) => a | b, '^': (a, b) => a ^ b, '&': (a, b) => a & b, '<<': (a, b) => a << b, '>>': (a, b) => a >> b,
  '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => (b ? Math.trunc(a / b) : fail('This divides by zero.')),
};
/** Reads something to work out. Returns a function that does it once the names are known. */
function expression(list) {
  let at = 0;
  const is = (sign) => list[at]?.sign === sign;
  const expect = (sign) => { if (!is(sign)) fail(`A ${sign} is missing.`); at++; };
  function single() {
    const token = list[at++];
    if (!token) fail('Something is missing at the end.');
    if (token.value !== undefined) return () => token.value;
    if (token.sign === '-') { const of = single(); return (names) => -of(names); }
    if (token.sign === '~') { const of = single(); return (names) => ~of(names); }
    if (token.sign === '(') { const of = level(0); expect(')'); return of; }
    if (token.name === undefined) fail(`${token.sign ?? 'This'} is not understood here.`);
    const part = token.name.toLowerCase();
    if ((part === 'low' || part === 'high') && is('(')) {
      at++;
      const of = level(0);
      expect(')');
      return (names) => (part === 'low' ? of(names) & 255 : of(names) >> 8 & 255);
    }
    if (part === 'here') return (names) => names.here;
    return (names) => names.find(token.name);
  }
  function level(depth) {
    if (depth === BINDS.length) return single();
    let left = level(depth + 1);
    while (BINDS[depth].includes(list[at]?.sign)) {
      const work = WORK[list[at++].sign], a = left, b = level(depth + 1);
      left = (names) => work(a(names), b(names));
    }
    return left;
  }
  const result = level(0);
  if (at < list.length) fail(`${list[at].name ?? list[at].sign ?? list[at].value ?? 'The end'} is not understood here.`);
  return result;
}

const REGISTER = /^v([\da-f])$/i;

/**
 * Turns a source text into a program.
 *
 * Returns the bytes, all mistakes with their lines, the machine and the speed
 * that the text names, the level it needs, which line every place comes from,
 * and the names of the places and the registers.
 */
export function assemble(source) {
  const errors = [];
  const numbers = new Map(); // name: { of, line, here } for "name = something"
  const registers = new Map(); // name: register
  const labels = new Map(); // name: place
  const taken = new Map(); // name: line
  const items = []; // { line, at, size, write }
  let machine = null, speed = null, needed = 0;
  let at = START, group = '', pictures = null;

  const attempt = (line, action) => {
    try { action(); } catch (error) {
      if (!(error instanceof Mistake)) throw error;
      errors.push({ line, message: error.message });
    }
  };
  const full = (name, scope) => (name[0] === '.' ? scope + name : name);
  /** What names stand for, seen from one line. */
  const view = (scope, here, busy = [], early = false) => ({
    here,
    find(short) {
      const name = full(short, scope);
      if (labels.has(name)) return labels.get(name);
      if (registers.has(name)) fail(`${name} is a register, and a number is needed here.`);
      const entry = numbers.get(name);
      if (!entry) return fail(early ? `${short} has to be known before this line.` : `There is nothing called ${short}.`);
      if (busy.includes(name)) fail(`${name} is explained by itself.`);
      return entry.of(view(entry.scope, entry.here, [...busy, name], early));
    },
  });
  const now = () => view(group, at, [], true); // for what cannot wait until all names are known
  const register = (name) => { const match = REGISTER.exec(name); return match ? parseInt(match[1], 16) : registers.get(full(name, group)); };

  function take(short, line) {
    const name = full(short, group);
    if (REGISTER.test(name)) fail(`${name} is a register, so it cannot be the name of something else.`);
    if (MEANINGS.has(name.toUpperCase())) fail(`${name} has a meaning of its own, so it cannot be a name.`);
    if (taken.has(name)) fail(`${name} is already used in line ${taken.get(name)}.`);
    if (name[0] === '.') fail(`${name} needs a name without a dot before it.`);
    taken.set(name, line);
    return name;
  }
  function operand(list) {
    const [first, second, third] = list;
    if (!first) fail('Something is missing between the commas.');
    if (first.sign === '[I]' && !second) return { kind: 'word', name: '[I]' };
    if (first.name !== undefined) {
      const upper = first.name.toUpperCase(), from = register(first.name);
      if (from !== undefined) {
        if (!second) return { kind: 'register', value: from };
        const to = second.sign === '-' && third?.name !== undefined && list.length === 3 ? register(third.name) : undefined;
        if (to !== undefined) return { kind: 'range', value: [from, to] };
      }
      if (upper === 'LONG') return { kind: 'long', of: expression(list.slice(1)) };
      if (!second && MEANINGS.has(upper) && upper !== 'HERE') return { kind: 'word', name: upper };
    }
    return { kind: 'number', of: expression(list) };
  }
  const value = ({ of }, from, to, names) => {
    const result = of(names);
    if (result >= from && result <= to) return result;
    return fail(`${result} does not fit here. It has to be from ${from} to ${to}.${to === 0xfff ? ' Farther places need LD I, LONG on the XO-CHIP.' : ''}`);
  };
  const add = (line, size, write) => {
    items.push({ line, at, size, write, scope: group });
    at += size;
    const room = MACHINES[machine ?? 'xochip'].memory;
    if (at > room) { at -= size; items.pop(); fail(`The program is too large. There is room for ${room - START} bytes.`); }
  };
  const inWords = (value16) => [value16 >> 8 & 255, value16 & 255];

  function instruction(name, list, line) {
    const operands = split(list).map(operand);
    const form = FORMS[name].find(([kinds]) => kinds.length === operands.length
      && kinds.every((kind, i) => kind.kind === operands[i].kind && kind.name === operands[i].name));
    if (!form) fail(`${name} cannot be written like this.`);
    const [kinds, code, level = 0, called = name] = form;
    if (machine && level > MACHINES[machine].level) fail(`${called} needs the ${level === XO ? '' : 'SUPER-CHIP or the '}XO-CHIP.`);
    needed = Math.max(needed, level);
    add(line, kinds.includes(long) ? 4 : 2, (names) => {
      const values = operands.map((given, i) => (given.of ? value(given, kinds[i].from ?? 0, kinds[i].to ?? 0xffff, names) : given.value));
      return [code(...values)].flat().flatMap(inWords);
    });
  }

  const DATA = {
    DB: (list, line) => {
      if (!list.length) fail('DB needs something to put here.');
      const parts = split(list).map((part) => {
        const [{ text, dots } = fail('Something is missing between the commas.')] = part;
        if (part.length === 1 && text !== undefined) return { size: text.length, write: () => [...text].map((letter) => letter.charCodeAt(0) & 255) };
        if (part.length === 1 && dots) {
          if (dots.length % 8) fail(`A row of a picture needs 8 or 16 dots, and this one has ${dots.length}.`);
          return { size: dots.length / 8, write: () => dots.match(/.{8}/g).map((row) => parseInt(row.replaceAll('.', '0').replaceAll('#', '1'), 2)) };
        }
        const of = expression(part);
        return { size: 1, write: (names) => [value({ of }, -128, 255, names) & 255] };
      });
      add(line, parts.reduce((sum, { size }) => sum + size, 0), (names) => parts.flatMap(({ write }) => write(names)));
    },
    DW: (list, line) => {
      if (!list.length) fail('DW needs something to put here.');
      const parts = split(list).map((part) => ({ of: expression(part) }));
      add(line, parts.length * 2, (names) => parts.flatMap((part) => inWords(value(part, -32768, 65535, names))));
    },
    DS: (list, line) => {
      const [length, fill] = split(list).map((part) => ({ of: expression(part) }));
      if (!length) fail('DS needs a number of bytes.');
      const size = value(length, 0, 65536, now());
      add(line, size, (names) => new Array(size).fill(fill ? value(fill, -128, 255, names) & 255 : 0));
    },
    ORG: (list, line) => {
      const goal = expression(list)(now());
      if (goal < at) fail(`ORG cannot go back: the program is already at ${at}.`);
      const size = goal - at;
      add(line, size, () => new Array(size).fill(0));
    },
    ALIGN: (list, line) => {
      const step = value({ of: expression(list) }, 1, 4096, now());
      const size = (step - at % step) % step;
      add(line, size, () => new Array(size).fill(0));
    },
    MACHINE: ([given, more], line) => {
      const name = given?.name?.toLowerCase();
      if (more || !Object.hasOwn(MACHINES, name ?? '')) fail(`MACHINE needs chip8, superchip, hp48 or xochip.`);
      machine = name;
    },
    SPEED: (list) => { speed = value({ of: expression(list) }, 1, 20000, now()); },
  };

  /** Rows of a picture in four colours. All rows of the first plane come first, as DRW wants them. */
  function picture(rows, line) {
    if (rows.length % 8) fail(`A row of a picture needs 8 or 16 dots, and this one has ${rows.length}.`);
    if (pictures && pictures.at === at) { pictures.rows.push(rows); pictures.item.size += rows.length / 4; at += rows.length / 4; return; }
    const all = [rows];
    add(line, rows.length / 4, () => [1, 2].flatMap((plane) => all.flatMap((row) => row.match(/.{8}/g).map((part) => (
      [...part].reduce((sum, dot) => sum * 2 + (Number(dot === '.' ? 0 : dot) & plane ? 1 : 0), 0))))));
    pictures = { rows: all, item: items.at(-1), at };
  }

  source.split(/\r?\n/).forEach((text, index) => attempt(index + 1, () => {
    const line = index + 1;
    const drawn = /^\s*(?:(\.?\w+)\s*:)?\s*pic\s+([.0-3]+)\s*(?:;.*)?$/i.exec(text);
    let list = drawn ? (drawn[1] ? [{ name: drawn[1] }, { sign: ':' }] : []) : tokens(text);
    if (!list.length && !drawn) return;
    if (list[1]?.sign === ':' && list[0].name !== undefined) {
      const name = take(list[0].name, line);
      labels.set(name, at);
      if (list[0].name[0] !== '.') group = name;
      pictures = null;
      list = list.slice(2);
    }
    if (drawn) { if (pictures) pictures.at = at; picture(drawn[2], line); return; }
    pictures = null;
    if (!list.length) return;
    const [first, ...rest] = list;
    if (first.name === undefined) fail('A line begins with a name or an instruction.');
    if (rest[0]?.sign === '=') {
      const name = take(first.name, line);
      const same = rest.length === 2 && rest[1].name !== undefined ? register(rest[1].name) : undefined;
      if (same !== undefined) registers.set(name, same);
      else numbers.set(name, { of: expression(rest.slice(1)), here: at, scope: group });
      return;
    }
    const name = first.name.toUpperCase();
    if (Object.hasOwn(FORMS, name)) instruction(name, rest, line);
    else if (Object.hasOwn(DATA, name)) DATA[name](rest, line);
    else fail(name === 'PIC' ? 'PIC needs a row of dots and the numbers 1 to 3.' : `${first.name} is not an instruction.`);
  }));

  const bytes = new Uint8Array(at - START), lines = new Map(), names = new Map();
  for (const [name, place] of labels) if (!names.has(place)) names.set(place, name);
  for (const item of items) {
    if (item.size) lines.set(item.at, item.line);
    attempt(item.line, () => bytes.set(item.write(view(item.scope, item.at)), item.at - START));
  }
  for (const [name, entry] of numbers) attempt(taken.get(name), () => entry.of(view(entry.scope, entry.here, [name])));
  const named = new Map();
  for (const [name, number] of registers) if (!named.has(number)) named.set(number, name.split('.').at(-1));
  errors.sort((a, b) => a.line - b.line);
  return { bytes, errors, machine, speed, level: needed, lines, names, registers: named };
}
