// Lets our Game Boy Color, mGBA and Gambatte run the same made-up programs, and
// compares what they write down: the registers of the Color, where the picture
// and the timer stand after a random time, block copies of both kinds at random
// moments, both speeds, the banks of both memories, and at the end the first
// 1 KB of both banks of the memory of the screen.
//
// Needs Linux with gcc and the packages libmgba-dev and libretro-gambatte:
//   gcc -O2 -o /tmp/mgba-run tools/compare/mgba-run.c -lmgba
//   gcc -O2 -o /tmp/gambatte-run tools/compare/gambatte-run.c -ldl
//   node tools/compare/color-hardware.mjs /tmp/mgba-run /tmp/gambatte-run [programs] [first]
import { chance, compare, hex, random } from './shared.mjs';

const pick = (list) => list[random(list.length)];
const NAMES = {
  0x04: 'DIV', 0x05: 'TIMA', 0x07: 'TAC', 0x0f: 'IF', 0x40: 'LCDC', 0x41: 'STAT', 0x44: 'LY', 0x4d: 'KEY1', 0x4f: 'VBK', 0x51: 'HDMA1', 0x52: 'HDMA2', 0x53: 'HDMA3', 0x54: 'HDMA4', 0x55: 'HDMA5',
  0x68: 'BCPS', 0x69: 'BCPD', 0x6a: 'OCPS', 0x6b: 'OCPD', 0x6c: 'OPRI', 0x70: 'SVBK', 0x72: 'ff72', 0x73: 'ff73', 0x74: 'ff74', 0x75: 'ff75',
};
const set = (register, value) => [0x3e, value, 0xe0, register];
const NOTES = 0xc100, SETTLE = 0x0400, FINISH = 0x0500, WAIT = 0x0600, PREPARE = 0x0700;
const call = (place) => [0xcd, place & 0xff, place >> 8];
// The kinds of step to use, for example KINDS=note,wait,copy
// Gambatte 0.5 does not start the timer anew when the divider is cleared, so it is only compared with mGBA alone
const withTimer = process.argv[3] === '-';
const KINDS = process.env.KINDS?.split(',');
const STEPS = Number(process.env.STEPS ?? 20); // at least so many, and less than three times as many

/** Steps are `[what it does, bytes, how many notes it takes]`. */
function makeStep() {
  const note = (register) => [`note ${NAMES[register]}`, [0xf0, register, 0x22], 1];
  const change = (register, value) => [`${NAMES[register]}=${hex(value)}`, set(register, value), 0];
  const kinds = {
    note: () => note(pick([withTimer ? 0x05 : 0x04, 0x41, 0x41, 0x44, 0x55, 0x55])),
    other: () => note(pick([0x4d, 0x4f, 0x68, 0x69, 0x6a, 0x6b, 0x70])),
    wait: () => { const n = 1 + random(12); return [`${n} nops`, Array(n).fill(0), 0]; },
    long: () => { const n = 1 + random(255); return [`wait ${n}`, [0x3e, n, ...call(WAIT)], 0]; },
    aim: () => pick([
      () => { const place = pick([0x4000, 0x5000, 0x6000, 0xc000, 0xd000]) + random(0x800); return [`from ${hex(place, 4)}`, [...set(0x51, place >> 8), ...set(0x52, place & 0xff)], 0]; },
      () => { const place = random(0x200) | (random(8) << 13); return [`to ${hex(place, 4)}`, [...set(0x53, place >> 8), ...set(0x54, place & 0xff)], 0]; },
    ])(),
    copy: () => change(0x55, random(16)),
    copyInPause: () => { const value = random(16); return [`in the pause HDMA5=${hex(value)}`, [0xf0, 0x44, 0xfe, 0x91, 0x20, 0xfa, ...set(0x55, value)], 0]; },
    breaks: () => { // Gambatte does not move another block if a copy that goes on is started anew within a break, so not then
      const value = 0x80 | random(24);
      return [`HDMA5=${hex(value)}`, [0xf0, 0x55, 0xcb, 0x7f, 0x20, 0x08, 0xf0, 0x41, 0xe6, 0x03, 0xfe, 0x02, 0x20, 0xf8, ...set(0x55, value)], 0];
    },
    stop: () => change(0x55, random(0x20)),
    banks: () => change(pick([0x4f, 0x70]), random(256)),
    colors: () => change(pick([0x68, 0x69, 0x6a, 0x6b]), random(256)),
    game: () => { const place = 0xd000 + random(0x100), value = random(256); return [`${hex(place, 4)}=${hex(value)}`, [0x3e, value, 0xea, place & 0xff, place >> 8], 0]; },
    readGame: () => { const place = 0xd000 + random(0x100); return [`note ${hex(place, 4)}`, [0xfa, place & 0xff, place >> 8, 0x22], 1]; },
    // once a copy has ended, because the descriptions say nothing about one that goes on meanwhile
    speed: () => ['switch speed', [0xf0, 0x55, 0xcb, 0x7f, 0x28, 0xfa, ...set(0x4d, 0x01), 0x10, 0x00, ...call(SETTLE)], 0],
  };
  const names = KINDS ?? ['note', 'note', 'other', 'wait', 'wait', 'long', 'long', 'aim', 'aim', 'copyInPause', 'breaks', 'banks', 'colors', 'game', 'readGame', 'speed'];
  return kinds[pick(names)]();
}

function makeProgram() {
  const code = [0xf3, 0xaf, 0xe0, 0xff, 0x31, 0xfe, 0xff, 0x21, NOTES & 0xff, NOTES >> 8, ...set(0x00, 0x30), ...set(0x07, 0x05), ...call(PREPARE), ...call(SETTLE), ...set(0x51, 0x40), ...set(0x53, 0x00)];
  const words = [];
  let notes = 0;
  for (let i = STEPS + random(2 * STEPS); i > 0; i--) {
    const [text, bytes, count] = makeStep();
    code.push(...bytes);
    words.push(count ? `${text} [${hex(NOTES + notes, 4)}]` : text);
    notes += count;
  }
  code.push(0xc3, FINISH & 0xff, FINISH >> 8);
  // The screen off in the pause and on again, and both timers from 0; then a few lines pass, as the first one is special
  const settle = [0xf0, 0x44, 0xfe, 0x90, 0x20, 0xfa, 0xaf, 0xe0, 0x40, 0xe0, 0x04, 0xe0, 0x05, 0x3e, 0x91, 0xe0, 0x40, 0xaf, 0xe0, 0x04, 0xe0, 0x05, 0x3e, 0x73, 0x3d, 0x20, 0xfd, 0xc9];
  const copy = (bank, to) => [...set(0x4f, bank), 0x11, 0x00, 0x80, 0x21, to & 0xff, to >> 8, 0x01, 0x00, 0x04, 0x1a, 0x22, 0x13, 0x0b, 0x78, 0xb1, 0x20, 0xf8];
  const finish = [0xf0, 0x55, 0xcb, 0x7f, 0x20, 0x03, 0xaf, 0xe0, 0x55, 0xf0, 0x44, 0xfe, 0x90, 0x20, 0xfa, 0xaf, 0xe0, 0x40, ...copy(0, 0xc400), ...copy(1, 0xc800), 0x18, 0xfe];
  // Both memories and the colours cleared, which the emulators start with different values
  const clear = (to, pages) => [0x21, 0x00, to, 0x06, pages, 0xaf, 0x0e, 0x10, ...Array(16).fill(0x22), 0x0d, 0x20, 0xed, 0x05, 0x20, 0xe8];
  const prepare = [
    0xf0, 0x44, 0xfe, 0x90, 0x20, 0xfa, 0xaf, 0xe0, 0x40, 0xe5, ...clear(0xc0, 0x10),
    ...[7, 6, 5, 4, 3, 2, 1].flatMap((bank) => [...set(0x70, bank), ...clear(0xd0, 0x0f)]), // not the page with the stack
    ...set(0x4f, 1), ...clear(0x80, 0x20), ...set(0x4f, 0), ...clear(0x80, 0x20),
    ...set(0x68, 0x80), ...set(0x6a, 0x80), 0xaf, 0x06, 0x40, 0xe0, 0x69, 0xe0, 0x6b, 0x05, 0x20, 0xf9, ...set(0x40, 0x91), 0xe1, 0xc9,
  ];
  const data = Array.from({ length: 0x3000 }, () => random(256));
  return { bytes: { 0x0150: code, [SETTLE]: settle, [FINISH]: finish, [PREPARE]: prepare, [WAIT]: [0x3d, 0x20, 0xfd, 0xc9], 0x4000: data }, words: words.join('; ') };
}

/** The notes that differ, and how many bytes of both banks. */
const show = (ours, theirs, wrong) => {
  const notes = wrong.filter((at) => at < 0x400), banks = wrong.length - notes.length;
  return `${notes.slice(0, 5).map((at) => `[${hex(0xc000 + at, 4)}] ours ${hex(ours[at])} theirs ${hex(theirs[at])}`).join(', ')}${banks ? `; ${banks} bytes for the screen, first [${hex(0xc000 + wrong[notes.length], 4)}]` : ''}`;
};

compare({ makeProgram, frames: 60, what: 'memory', isColor: true, show });
