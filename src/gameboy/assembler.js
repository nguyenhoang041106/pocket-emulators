import { expression, fail, Mistake, Names, split, tokenizer } from '../shared/language.js';
import { EXTENDED, LENGTHS, PLAIN, PORTS } from './language.js';

const SIZE = 0x8000; // of a cartridge without banks

/** The first bytes of all instructions that are written in the same way, apart from their numbers. */
const FORMS = new Map();
const NAMES = new Set(), WORDS = new Set();
[PLAIN, EXTENDED].forEach((table, isExtended) => table.forEach((form, code) => {
  if (!form) return;
  const [name, ...operands] = form, key = [name, ...operands.map(outline)].join(' ');
  if (!FORMS.has(key)) FORMS.set(key, []);
  FORMS.get(key).push({ codes: isExtended ? [0xcb, code] : name === 'STOP' ? [code, 0] : [code], operands });
  NAMES.add(name);
  for (const operand of operands) if (typeof operand === 'string' && !(operand in LENGTHS)) WORDS.add(operand);
}));
/** What can be seen of an operand before the numbers are known. */
function outline(operand) {
  if (operand === '[n16]' || operand === '[port]') return '[#]';
  if (operand === 'SP+step') return 'SP#';
  return typeof operand === 'number' || operand in LENGTHS ? '#' : operand;
}

const tokens = tokenizer(String.raw`\[\s*hl\s*[-+]\s*\]|[[\]]`);
const lowHigh = (word) => [word & 255, word >> 8 & 255];

/**
 * Turns a source text into a cartridge of 32 KB without banks.
 *
 * ORG says where to go on, and may also name a place in the RAM, where DS only
 * keeps room. Returns the bytes, all mistakes with their lines, and the names of
 * the places.
 */
export function assemble(source) {
  const errors = [], items = []; // items: { line, at, size, write, names }
  const rom = new Uint8Array(SIZE), isTaken = new Uint8Array(SIZE);
  const words = new Names({
    check(name) {
      if (WORDS.has(name.toUpperCase())) fail(`${name} is a register or a condition, so it cannot be a name.`);
      if (PORTS.has(name.toUpperCase()) || name.toLowerCase() === 'here') fail(`${name} is already the name of something else.`);
    },
    look: (name) => PORTS.get(name.toUpperCase()),
  });
  let at = 0;

  const attempt = (line, action) => {
    try { action(); } catch (error) {
      if (!(error instanceof Mistake)) throw error;
      errors.push({ line, message: error.message });
    }
  };
  const value = (of, from, to, names) => {
    const result = of(names);
    return result >= from && result <= to ? result : fail(`${result} does not fit here. It has to be from ${from} to ${to}.`);
  };
  const early = (list, from, to) => value(expression(list), from, to, words.view(at, true));
  function add(line, size, write) {
    if (at >= SIZE) fail('This place is not on the cartridge. There, only DS can be used, to keep room.');
    if (at + size > SIZE) fail('The cartridge is full. It has room for 32 KB.');
    if (isTaken.subarray(at, at + size).some((taken) => taken)) fail('There is something else already at this place.');
    isTaken.fill(1, at, at + size);
    items.push({ line, at, size, write, names: words.view(at) });
    at += size;
  }

  function operand(list) {
    const [first] = list;
    if (!first) fail('Something is missing between the commas.');
    if (first.sign?.startsWith('[HL')) return { key: first.sign };
    if (first.sign === '[') {
      if (list.at(-1).sign !== ']') fail('A ] is missing.');
      const inside = list.slice(1, -1), word = `[${inside[0]?.name?.toUpperCase()}]`;
      return inside.length === 1 && WORDS.has(word) ? { key: word } : { key: '[#]', of: expression(inside) };
    }
    const word = first.name?.toUpperCase();
    if (list.length === 1 && WORDS.has(word)) return { key: word };
    if (word === 'SP') return { key: 'SP#', of: expression([{ value: 0 }, ...list.slice(1)]) };
    return { key: '#', of: expression(list) };
  }
  function instruction(name, list, line) {
    const given = split(list).map(operand), forms = FORMS.get([name, ...given.map(({ key }) => key)].join(' '));
    if (!forms) fail(`${name} cannot be written like this.`);
    const [{ codes, operands }] = forms, size = codes.length + operands.reduce((sum, kind) => sum + (LENGTHS[kind] ?? 0), 0);
    add(line, size, (names) => {
      let first = codes;
      const more = operands.flatMap((kind, i) => {
        const { of } = given[i];
        switch (kind) {
          case 'n8': return [value(of, -128, 255, names) & 255];
          case 'n16': case '[n16]': return lowHigh(value(of, -32768, 65535, names));
          case '[port]': return [value(of, 0xff00, 0xffff, names) & 255];
          case 'step': case 'SP+step': return [value(of, -128, 127, names) & 255];
          case 'near': {
            const far = ((of(names) - names.here - size) << 16) >> 16; // the addresses go around
            return far >= -128 && far <= 127 ? [far & 255] : fail('This is too far away for JR. JP reaches it.');
          }
          default:
        }
        if (typeof kind !== 'number') return [];
        const wanted = of(names), form = forms.find((one) => one.operands[i] === wanted);
        first = (form ?? fail(`${wanted} does not fit here. It can be ${forms.map((one) => one.operands[i]).filter((one, n, all) => all.indexOf(one) === n).join(', ')}.`)).codes;
        return [];
      });
      return [...first, ...more];
    });
  }

  const DATA = {
    DB(list, line) {
      if (!list.length) fail('DB needs something to put here.');
      const parts = split(list).map((part) => {
        const [{ text } = fail('Something is missing between the commas.')] = part;
        if (part.length === 1 && text !== undefined) return { size: text.length, write: () => [...text].map((letter) => letter.charCodeAt(0) & 255) };
        const of = expression(part);
        return { size: 1, write: (names) => [value(of, -128, 255, names) & 255] };
      });
      add(line, parts.reduce((sum, { size }) => sum + size, 0), (names) => parts.flatMap(({ write }) => write(names)));
    },
    DW(list, line) {
      if (!list.length) fail('DW needs something to put here.');
      const parts = split(list).map(expression);
      add(line, parts.length * 2, (names) => parts.flatMap((of) => lowHigh(value(of, -32768, 65535, names))));
    },
    DS(list, line) {
      const [length, fill] = split(list);
      if (!length) fail('DS needs a number of bytes.');
      const size = early(length, 0, 0x8000), of = fill && expression(fill);
      if (at >= SIZE) at += size; else add(line, size, (names) => new Array(size).fill(of ? value(of, -128, 255, names) & 255 : 0));
    },
    ORG(list) { at = early(list, 0, 0xffff); },
  };
  /** Eight dots of a tile in four shades. */
  function picture(row, line) {
    if (row.length !== 8) fail(`A row of a tile has 8 dots, and this one has ${row.length}.`);
    const dots = [...row].map((dot) => (dot === '.' ? 0 : Number(dot)));
    add(line, 2, () => [1, 2].map((plane) => dots.reduce((sum, dot) => sum * 2 + (dot & plane ? 1 : 0), 0)));
  }

  source.split(/\r?\n/).forEach((text, index) => attempt(index + 1, () => {
    const line = index + 1, drawn = /^([^;]*?\bpic\s+)([.0-3]+)\s*(?:;.*)?$/i.exec(text);
    let list = tokens(drawn ? drawn[1] : text); // a row of dots is not made of words
    if (list[1]?.sign === ':' && list[0].name !== undefined) {
      words.label(list[0].name, line, at);
      list = list.slice(2);
    }
    if (!list.length) return;
    const [first, ...rest] = list;
    if (first.name === undefined) fail('A line begins with a name or an instruction.');
    if (rest[0]?.sign === '=') { words.number(words.take(first.name, line), expression(rest.slice(1)), at); return; }
    const name = first.name.toUpperCase();
    if (name === 'PIC') { picture(drawn?.[2] ?? fail('PIC needs a row of dots like ..1233.. here.'), line); return; }
    if (NAMES.has(name)) instruction(name, rest, line);
    else if (Object.hasOwn(DATA, name)) DATA[name](rest, line);
    else fail(`${first.name} is not an instruction.`);
  }));

  for (const { line, at: place, write, names } of items) attempt(line, () => rom.set(write(names), place));
  words.tryAll(attempt);
  errors.sort((a, b) => a.line - b.line);
  return { rom, errors, names: words.places() };
}
