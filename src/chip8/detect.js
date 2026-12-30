import { LEVELS, MACHINES } from './machines.js';
import { walk } from './walk.js';

/** The first level that knows an instruction, as far as it tells anything. */
function levelOf(op) {
  const high = op >> 12, low = op & 0xff;
  if (op === 0xf000 || op === 0xf002 || (high === 5 && ((op & 15) === 2 || (op & 15) === 3)) || (high === 15 && (low === 0x01 || low === 0x3a)) || op >> 4 === 0x00d) return LEVELS.xochip;
  if (op >> 4 === 0x00c || (op >= 0x00fb && op <= 0x00ff) || (high === 13 && (op & 15) === 0) || (high === 15 && (low === 0x30 || low === 0x75 || low === 0x85))) return LEVELS.superchip;
  return LEVELS.chip8;
}

/** The machine a program was most likely written for. */
export function guessMachine(rom, name = '') {
  if (/\.xo8$/i.test(name) || rom.length > MACHINES.chip8.memory - 0x200) return 'xochip';
  const { reached, word } = walk(rom, LEVELS.xochip);
  const level = Math.max(/\.sc8$/i.test(name) ? 1 : 0, ...[...reached.keys()].map((at) => levelOf(word(at))));
  return ['chip8', 'superchip', 'xochip'][level];
}
