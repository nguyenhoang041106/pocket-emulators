import { describe } from './disassembler.js';

const hex = (value, digits) => value.toString(16).toUpperCase().padStart(digits, '0');
const FAR = 12; // bytes before the wanted lines from which reading begins

/**
 * The instructions around a place, as many before and after it as asked for.
 * They are not equally long, so what comes before a place is only a guess: it is
 * read from farther back, where the reading leads to just this place.
 */
export function listing(read, place, before, after, names = new Map()) {
  const line = (at) => {
    const { text, length, known } = describe(read, at, names);
    return { at, name: names.get(at), text, known, length, bytes: Array.from({ length }, (_, i) => hex(read((at + i) & 0xffff), 2)).join(' ') };
  };
  const earlier = () => {
    for (let from = Math.max(0, place - before * 3 - FAR); from < place; from++) {
      const rows = [];
      let at = from;
      for (; at < place; at += rows.at(-1).length) rows.push(line(at));
      if (at === place) return rows.slice(-before);
    }
    return [];
  };
  const rows = before ? earlier() : [];
  for (let at = place, left = after; left > 0 && at <= 0xffff; left--) {
    rows.push(line(at));
    at += rows.at(-1).length;
  }
  return rows;
}
