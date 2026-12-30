// Reads one register, or a place in memory, in every machine cycle of some
// lines of the picture, on our Game Boy Color, mGBA and Gambatte, and prints
// from which cycle on each of them gives another value than ours.
//
// Needs the same as color-hardware.mjs:
//   node tools/compare/color-moments.mjs /tmp/mgba-run /tmp/gambatte-run stat|ly|colour|screen|sprites [speed 1 or 2]
import { compare, hex } from './shared.mjs';

const [, , , , what = 'stat', speed = '1'] = process.argv;
process.argv.splice(4); // compare has its own
const isDouble = speed === '2', LINE = isDouble ? 228 : 114;
const PLACES = { stat: 0xff41, ly: 0xff44, colour: 0xff69, screen: 0x8000, sprites: 0xfe00 }, place = PLACES[what];
const set = (register, value) => [0x3e, value, 0xe0, register];
const READS = 32, LINES = [0, 1, 2, 142, 143, 144, 145, 152, 153, 154, 155];
const cycles = LINES.flatMap((line) => Array.from({ length: LINE }, (_, i) => line * LINE + i)).filter((cycle) => cycle > 40);
const programs = Array.from({ length: Math.ceil(cycles.length / READS) }, (_, i) => cycles.slice(i * READS, (i + 1) * READS));

/** Exactly n cycles, n at least 40. */
function wait(n) {
  const out = [];
  let left = n;
  const long = Math.floor((left - 30) / 1028);
  if (long > 0) { out.push(...Array(long).fill([0x3e, 0x00, 0x3d, 0x20, 0xfd, 0x00, 0x00, 0x00]).flat()); left -= long * 1028; } // 2 + 256 * 4 - 1 + 3
  const loops = Math.floor((left - 5) / 4);
  if (loops > 0) { const n256 = Math.min(loops, 255); out.push(0x3e, n256, 0x3d, 0x20, 0xfd); left -= 2 + n256 * 4 - 1; }
  while (left >= 1028 - 10) { out.push(0x3e, 0xff, 0x3d, 0x20, 0xfd); left -= 2 + 255 * 4 - 1; }
  return [...out, ...Array(left).fill(0x00)];
}
let next = 0;
function makeProgram() {
  const reads = programs[next++];
  const settle = [
    0xf0, 0x44, 0xfe, 0x90, 0x20, 0xfa, 0xaf, 0xe0, 0x40,
    0xaf, 0xea, 0x00, 0xfe, 0xea, 0x00, 0x80, ...set(0x68, 0x00), 0xaf, 0xe0, 0x69, ...set(0x40, 0x91), 0xc9,
  ];
  const code = [0xf3, 0xaf, 0xe0, 0xff, 0x31, 0xfe, 0xff, 0x21, 0x00, 0xc0, ...set(0x00, 0x30), ...(isDouble ? [...set(0x4d, 0x01), 0x10, 0x00] : [])];
  for (const cycle of reads) code.push(0xcd, 0x00, 0x04, ...wait(cycle - 7), 0xfa, place & 0xff, place >> 8, 0x22); // back 4, the read in cycle 4 of its instruction
  code.push(0x18, 0xfe);
  return { bytes: { 0x0400: settle, 0x0500: code, 0x0150: [0xc3, 0x00, 0x05] }, words: '' };
}

process.argv.push(String(programs.length), '1', '100000');
compare({
  makeProgram, frames: 3 * READS, what: 'memory', length: READS, isColor: process.env.MODEL !== 'first',
  show: (ours, theirs, wrong, number) => wrong.map((at) => {
    const cycle = programs[number - 1][at];
    return `line ${Math.floor(cycle / LINE)} cycle ${cycle % LINE}: ours ${hex(ours[at])} theirs ${hex(theirs[at])}`;
  }).join(', '),
});
