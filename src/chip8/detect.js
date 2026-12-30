import { describe } from './disassembler.js';
import { LEVELS, MACHINES } from './machines.js';
import { walk } from './walk.js';

/** The first level that has an instruction, as far as it tells anything. */
function levelOf(op) {
  if (op >> 12 === 13 && (op & 15) === 0) return LEVELS.superchip; // on the original it draws nothing
  const bytes = [op >> 8, op & 0xff, 0, 0];
  return Object.values(LEVELS).find((level) => describe(bytes, 0, level).known) ?? LEVELS.chip8;
}

/** The machine a program was most likely written for. */
export function guessMachine(rom, name = '') {
  if (/\.xo8$/i.test(name) || rom.length > MACHINES.chip8.memory - 0x200) return 'xochip';
  const { reached, word } = walk(rom, LEVELS.xochip);
  const level = Math.max(/\.sc8$/i.test(name) ? 1 : 0, ...[...reached.keys()].map((at) => levelOf(word(at))));
  return ['chip8', 'superchip', 'xochip'][level];
}
