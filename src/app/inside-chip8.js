// What the debugger shows of a CHIP-8 machine.
import { hex } from '../chip8/chip8.js';
import { listing } from '../chip8/listing.js';
import { parts } from './picture.js';

const LIGHT = [...parts('#ffb454'), 255];

const plain = (key, label, digits) => ({
  label, digits,
  read: (machine) => machine[key],
  write(machine, value) { machine[key] = Math.min(value, digits === 4 ? machine.last : 255); },
});

export const insideChip8 = {
  registers: Array.from({ length: 16 }, (_, at) => ({
    label: `V${hex(at, 1)}`, digits: 2,
    called: ({ registers }) => registers?.get(at),
    read: ({ v }) => v[at],
    write({ v }, value) { v[at] = value; },
  })),
  values: [plain('pc', 'PC', 4), plain('i', 'I', 4), plain('delay', 'DT', 2), plain('sound', 'ST', 2)],
  facts: {
    Frame: ({ machine }) => machine.frame,
    Step: ({ machine }) => machine.time,
    Calls: ({ machine: { sp, stack } }) => ({ value: sp, about: [...stack.subarray(0, sp)].map((at) => hex(at)).join(' ') }),
  },
  pc: ({ pc }) => pc,
  list: ({ player, names }, at, before, after) => listing(player.machine, at, before, after, names).map((row) => ({ ...row, place: row.at })),
  followed: 'I',
  follow: ({ i }) => i,
  size: ({ memory }) => memory.length,
  read: ({ memory }, at) => memory[at % memory.length],
  /** A sprite: a row of eight dots in each byte. */
  draw(data, byteAt) {
    for (let dot = 0; dot < 128; dot++) if (byteAt(dot >> 3) >> 7 - (dot & 7) & 1) data.set(LIGHT, dot * 4);
  },
};
