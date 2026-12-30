import { DIRECTIVES, INSTRUCTIONS } from '../chip8/assembler.js';

const WORDS = new Set([...INSTRUCTIONS, ...DIRECTIVES]);
const PART = /(;.*)|("(?:[^"\\\n]|\\.)*"?|'\\?.')|((?<=\bpic[ \t]+)[.0-3]+|%[.#]+)|(\.?[a-z_]\w*[ \t]*:)|(0x[\da-f]+\b|[$#][\da-f]+\b|\b0b[01]+\b|\b\d+\b)|(\.?[a-z_]\w*)|(\[\s*i\s*\])/gi;
const safe = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** Source text as HTML, with a class for every kind of word. */
export function colourise(source) {
  let out = '', from = 0;
  for (const match of source.matchAll(PART)) {
    const [all, aside, text, dots, place, number, name, square] = match;
    const kind = aside !== undefined ? 'aside' : text !== undefined ? 'text' : dots !== undefined ? 'dots' : place !== undefined ? 'place' : number !== undefined ? 'number'
      : square !== undefined || /^(v[\da-f]|i|dt|st)$/i.test(name) ? 'register' : WORDS.has(name.toUpperCase()) ? 'does' : null;
    out += safe(source.slice(from, match.index));
    out += kind ? `<i class="${kind}">${safe(all)}</i>` : safe(all);
    from = match.index + all.length;
  }
  return out + safe(source.slice(from));
}
