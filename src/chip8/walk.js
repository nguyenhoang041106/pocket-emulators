import { LEVELS } from './machines.js';

const START = 0x200;

/**
 * Follows a program from its start through jumps, calls and skips. Returns the
 * places of all instructions it can reach, as far as that can be known without
 * running it, and what the instructions point at.
 */
export function walk(rom, level) {
  const end = START + rom.length;
  const word = (at) => rom[at - START] << 8 | (rom[at + 1 - START] ?? 0);
  const reached = new Map(); // place: length
  const jumps = new Set(), calls = new Set(), data = new Set();
  const open = [START];
  while (open.length) {
    const at = open.pop();
    if (reached.has(at) || at < START || at + 1 >= end) continue;
    const op = word(at), kind = op >> 12, address = op & 0xfff;
    const long = op === 0xf000 && level === LEVELS.xochip;
    if (op === 0 || (kind === 0 && op > 0xff)) continue; // no program goes through here
    reached.set(at, long ? 4 : 2);
    const next = at + (long ? 4 : 2);
    if (kind === 1 || kind === 0xb) { jumps.add(address); open.push(address); continue; }
    if (op === 0x00ee || op === 0x00fd) continue;
    if (kind === 2) { calls.add(address); open.push(address); }
    if (kind === 0xa) data.add(address);
    if (long) data.add(word(at + 2));
    const skips = kind === 3 || kind === 4 || (kind === 5 && (op & 15) === 0) || kind === 9 || kind === 0xe;
    if (skips) open.push(next + (word(next) === 0xf000 && level === LEVELS.xochip ? 4 : 2));
    open.push(next);
  }
  return { reached, jumps, calls, data, word };
}
