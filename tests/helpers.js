import { Chip8 } from '../src/chip8/chip8.js';

/** A machine with a program made of 16-bit words. */
export function machineWith(words, options = {}) {
  const rom = Uint8Array.from(words.flatMap((word) => [word >> 8, word & 0xff]));
  return new Chip8(rom, { seed: 1, speed: 1000, ...options });
}
/** Runs one step for each word of the program, or as many as given. */
export function ran(words, options = {}, steps = words.length) {
  const machine = machineWith(words, options);
  for (let i = 0; i < steps; i++) machine.step();
  return machine;
}
/** The dots that are on, as "x,y" in dots of the large picture. */
export function lit(machine, plane = 3) {
  const out = [];
  machine.display.forEach((dot, at) => { if (dot & plane) out.push(`${at & 127},${at >> 7}`); });
  return out;
}
/** A part of the picture as text, in dots of the current size. */
export function picture(machine, x, y, width, height) {
  const size = machine.hires ? 1 : 2;
  return Array.from({ length: height }, (_, row) => Array.from({ length: width }, (_, column) => (
    '.12#'[machine.display[(y + row) * size * 128 + (x + column) * size]])).join(''));
}
export const ALL = ['chip8', 'superchip', 'hp48', 'xochip'];
