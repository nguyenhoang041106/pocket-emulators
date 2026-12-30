import { hex } from './chip8.js';
import { describe } from './disassembler.js';
import { LEVELS } from './machines.js';

/** The instructions around a place, as many before and after it as asked for. */
export function listing(machine, place, before, after, names = new Map()) {
  const { memory, level } = machine;
  const isLong = (at) => level === LEVELS.xochip && memory[at] === 0xf0 && memory[at + 1] === 0;
  let at = place;
  for (let i = 0; i < before && at >= 2; i++) at -= at >= 4 && isLong(at - 4) ? 4 : 2;
  const rows = [], end = memory.length;
  for (let left = after; at + 1 < end && (at < place || left > 0);) {
    if (at >= place) left -= 1;
    const { text, length, known } = describe(memory, at, level, names);
    rows.push({ at, name: names.get(at), text, known, bytes: hex(memory[at] << 8 | memory[at + 1]) + (length === 4 ? ` ${hex(memory[at + 2] << 8 | memory[at + 3])}` : '') });
    at += length;
  }
  return rows;
}
