// What the assemblers of all machines have in common: words, sums and names.

/** A mistake in the source text. */
export class Mistake extends Error {}
export const fail = (message) => { throw new Mistake(message); };

/** Makes a function that cuts a line into words. `square` is a pattern for what this language has in square brackets. */
export function tokenizer(square) {
  const TOKEN = new RegExp(String.raw`\s*(?:(;.*)|"((?:[^"\\]|\\.)*)"|'(\\?.)'|%([.#]+)|(0x[\da-f]+|\$[\da-f]+|#[\da-f]+|0b[01]+|\d+)(?!\w)|(\.?[a-z_][\w]*)|(${square})|(<<|>>|[-+*/&|^~(),:=]))`, 'iy');
  return (line) => {
    const found = [];
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < line.length) {
      const from = TOKEN.lastIndex, match = TOKEN.exec(line);
      if (!match) {
        const rest = line.slice(from).trim();
        if (!rest) break;
        fail(rest[0] === '"' || rest[0] === "'" ? 'A quotation mark is missing.' : `${rest.split(/\s/)[0]} is not understood here.`);
      }
      const [, comment, text, letter, dots, digits, name, bracket, sign] = match;
      if (comment !== undefined) break;
      if (text !== undefined) found.push({ text: text.replace(/\\(.)/g, '$1') });
      else if (letter !== undefined) found.push({ value: letter.at(-1).charCodeAt(0) });
      else if (dots) found.push({ dots });
      else if (digits) found.push({ value: Number(digits.replace(/^[$#]/, '0x')) });
      else if (name) found.push({ name });
      else found.push({ sign: bracket ? bracket.replace(/\s/g, '').toUpperCase() : sign });
    }
    return found;
  };
}

/** Splits a list of tokens at the commas that are not in brackets. */
export function split(list) {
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
export function expression(list) {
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

/** Everything in a text that has a name. A name with a dot before it belongs to the last place without one. */
export class Names {
  group = '';
  labels = new Map(); // name: place
  numbers = new Map(); // name: { of, names } for "name = something"
  taken = new Map(); // name: line

  /** `check` fails for what cannot be a name, and `look` knows or refuses names that the text itself does not explain. */
  constructor({ check, look }) { Object.assign(this, { check, look }); }

  full(name, group = this.group) { return name[0] === '.' ? group + name : name; }
  take(short, line) {
    const name = this.full(short);
    this.check(name);
    if (this.taken.has(name)) fail(`${name} is already used in line ${this.taken.get(name)}.`);
    if (name[0] === '.') fail(`${name} needs a name without a dot before it.`);
    this.taken.set(name, line);
    return name;
  }
  label(short, line, at) {
    const name = this.take(short, line);
    this.labels.set(name, at);
    if (short[0] !== '.') this.group = name;
  }
  number(name, of, here) { this.numbers.set(name, { of, here, group: this.group }); }

  /** What names stand for, seen from one place. `isEarly` is for a value that is needed before the whole text was read. */
  view(here, isEarly = false, group = this.group, busy = []) {
    return {
      here,
      find: (short) => {
        const name = this.full(short, group), known = this.labels.get(name) ?? this.look(name);
        if (known !== undefined) return known;
        const entry = this.numbers.get(name);
        if (!entry) return fail(isEarly ? `${short} has to be known before this line.` : `There is nothing called ${short}.`);
        if (busy.includes(name)) fail(`${name} is explained by itself.`);
        return entry.of(this.view(entry.here, isEarly, entry.group, [...busy, name]));
      },
    };
  }
  /** Works every number out, also those that are not used. `attempt` is told the line, and what to do. */
  tryAll(attempt) {
    for (const [name, { of, here, group }] of this.numbers) attempt(this.taken.get(name), () => of(this.view(here, false, group, [name])));
  }
  /** The first name of every place. */
  places() {
    const names = new Map();
    for (const [name, place] of this.labels) if (!names.has(place)) names.set(place, name);
    return names;
  }
}
