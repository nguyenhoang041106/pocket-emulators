import test from 'node:test';
import assert from 'node:assert/strict';
import { darkBus, darkColorBus, pass, KEY1 } from './helpers-screen.js';
import { hex } from './helpers-cpu.js';

// What the four channels play, as numbers from 0 to 15.

const NR10 = 0xff10, NR11 = 0xff11, NR12 = 0xff12, NR13 = 0xff13, NR14 = 0xff14;
const NR21 = 0xff16, NR22 = 0xff17, NR23 = 0xff18, NR24 = 0xff19;
const NR30 = 0xff1a, NR32 = 0xff1c, NR33 = 0xff1d, NR34 = 0xff1e, WAVE = 0xff30;
const NR42 = 0xff21, NR43 = 0xff22, NR44 = 0xff23, NR52 = 0xff26, PCM12 = 0xff76, PCM34 = 0xff77;
const DIV = 0xff04, STEP = 2048, FADE = 8 * STEP; // machine cycles: 512 and 64 times in a second

/** The sound has just been switched on, with the divider at 0. */
function machine(bus = darkBus()) {
  bus.poke(NR52, 0x00);
  bus.poke(DIV, 0);
  pass(bus, 1);
  bus.poke(NR52, 0x80);
  return bus;
}
const level = (bus, channel) => bus.sound.level(channel - 1);
/** The levels of a channel, looked at every so many cycles. */
const levels = (bus, channel, count, every) => Array.from({ length: count }, () => { const now = level(bus, channel); pass(bus, every); return now; });
/** The same as runs: how long each level lasted, in cycles, without the first and the last one. */
function runs(bus, channel, cycles) {
  const all = levels(bus, channel, cycles, 1), out = [];
  for (const now of all) if (out.at(-1)?.[0] === now) out.at(-1)[1]++; else out.push([now, 1]);
  return out.slice(1, -1);
}
/** Starts the second channel, whose tone lasts `length` cycles for each eighth of its wave. */
function square(bus, { duty = 2, volume = 0xf0, length = 4 } = {}) {
  bus.poke(NR21, duty << 6);
  bus.poke(NR22, volume);
  bus.poke(NR23, (2048 - length) & 0xff);
  bus.poke(NR24, 0x80 | (2048 - length) >> 8);
  return bus;
}

// The two channels with a square wave

test('the wave of the first two channels is up for one, two, four or six eighths', () => {
  for (const [duty, up] of [[0, 1], [1, 2], [2, 4], [3, 6]]) {
    const bus = square(machine(), { duty, length: 5 });
    const waves = runs(bus, 2, 200);
    assert.ok(waves.length >= 6);
    for (const [now, long] of waves) assert.equal(long, now ? up * 5 : (8 - up) * 5, `shape ${duty}`);
  }
});

test('the first channel plays such a wave as well', () => {
  const bus = machine();
  bus.poke(NR11, 0x40);
  bus.poke(NR12, 0xa0);
  bus.poke(NR13, 0xf6);
  bus.poke(NR14, 0x87);
  assert.deepEqual(runs(bus, 1, 200).slice(0, 2).sort(), [[0, 60], [10, 20]]);
});

test('a channel that is off stands still, whatever the others play', () => {
  const alone = square(machine(), { length: 5 }), other = square(machine(), { length: 5 });
  const stop = (bus) => { pass(bus, 7); bus.poke(NR22, 0x00); };
  stop(alone); stop(other);
  other.poke(NR12, 0xf0); other.poke(NR13, 0xf0); other.poke(NR14, 0x87); // the first channel plays
  for (const bus of [alone, other]) { pass(bus, 13); bus.poke(NR22, 0xf0); bus.poke(NR24, 0x87); }
  assert.deepEqual(levels(other, 2, 60, 1), levels(alone, 2, 60, 1));
});

test('its pitch goes from 131072 waves in a second to 64', () => {
  for (const length of [1, 2048]) {
    const bus = square(machine(), { length });
    assert.ok(runs(bus, 2, 40 * length).every(([, long]) => long === 4 * length));
  }
});

test('a new pitch begins with the next eighth', () => {
  const bus = square(machine(), { duty: 0, length: 100 });
  while (!level(bus, 2)) pass(bus, 1);
  pass(bus, 30);
  bus.poke(NR23, 0xff);
  bus.poke(NR24, 0x07);
  let rest = 0;
  while (level(bus, 2)) { pass(bus, 1); rest++; }
  assert.equal(rest, 70);
  assert.deepEqual(runs(bus, 2, 30)[0], [15, 1]);
});

test('starting again does not begin the wave anew, but switching the sound off and on does', () => {
  const places = (between) => {
    const bus = square(machine(), { duty: 0, length: 10 });
    while (!level(bus, 2)) pass(bus, 1);
    between(bus);
    square(bus, { duty: 0, length: 10 });
    let wait = 0;
    while (level(bus, 2)) { pass(bus, 1); wait++; }
    while (!level(bus, 2)) { pass(bus, 1); wait++; }
    return wait;
  };
  const again = places(() => {}), anew = places((bus) => { bus.poke(NR52, 0); bus.poke(NR52, 0x80); });
  assert.ok(again >= 80 && again <= 82, `${again}`);
  assert.ok(anew >= 60 && anew <= 75, `${anew}`);
});

test('it is silent until the first eighth is over, and what is written is heard from the next one on', () => {
  const bus = square(machine(), { duty: 1, length: 10 }); // this wave is up at first
  assert.deepEqual(levels(bus, 2, 12, 1), Array(12).fill(0));
  while (!level(bus, 2)) pass(bus, 1);
  bus.poke(NR21, 0x00); // this one is not up where it stands
  assert.deepEqual(levels(bus, 2, 12, 1), [...Array(10).fill(15), 0, 0]);
});

test('the first eighth lasts three cycles longer, or two when the channel played already', () => {
  const bus = square(machine(), { duty: 3, length: 10 });
  assert.deepEqual(levels(bus, 2, 15, 1), [...Array(13).fill(0), 15, 15]);
  square(bus, { duty: 1, length: 10 });
  assert.deepEqual(levels(bus, 2, 14, 1), [...Array(12).fill(15), 0, 0]);
});

test('a slide of the first channel can be heard', () => {
  const bus = machine();
  bus.poke(NR10, 0x15);
  bus.poke(NR11, 0x80);
  bus.poke(NR12, 0xf0);
  bus.poke(NR13, 0x08);
  bus.poke(NR14, 0x87); // 1800
  const heard = () => (runs(bus, 1, 3500).at(-1) ?? [0, 0])[1] / 4;
  assert.equal(heard(), 2048 - 1800);
  while (bus.sound.step !== 3) pass(bus, 1);
  pass(bus, 250);
  assert.equal(heard(), 2048 - 1856);
});

// The volume

test('the volume goes down or up at its own pace and stays at the end', () => {
  for (const [volume, expected] of [
    [0xf1, [15, 14, 13, 12]], [0x31, [3, 2, 1, 0, 0, 0]], [0x39, [3, 4, 5, 6]], [0xd9, [13, 14, 15, 15, 15]], [0x90, [9, 9, 9]], [0x98, [9, 9, 9]],
    [0x82, [8, 8, 7, 7, 6, 6]], [0x07, [0]],
  ]) {
    const bus = square(machine(), { volume });
    const heard = expected.map(() => { const loudest = Math.max(...levels(bus, 2, 40, 1)); pass(bus, FADE - 40); return loudest; });
    assert.deepEqual(heard, expected, hex(volume));
  }
});

test('the first change comes at the eighth step', () => {
  const bus = square(machine(), { volume: 0xf1, length: 1 });
  pass(bus, 8 * STEP - 50);
  assert.equal(Math.max(...levels(bus, 2, 40, 1)), 15);
  pass(bus, 10);
  assert.equal(Math.max(...levels(bus, 2, 40, 1)), 14);
});

test('a channel at volume 0 still counts as playing', () => {
  const bus = square(machine(), { volume: 0x11 });
  pass(bus, 5 * FADE);
  assert.equal(level(bus, 2), 0);
  assert.equal(bus.peek(NR52) & 0x02, 0x02);
});

test('starting again brings the volume back', () => {
  const bus = square(machine(), { volume: 0xf1 });
  pass(bus, 4 * FADE);
  square(bus, { volume: 0xf1 });
  assert.equal(Math.max(...levels(bus, 2, 40, 1)), 15);
});

test('writing the volume while the channel plays changes it in an odd way that some games use', () => {
  const after = (first, ...then) => {
    const bus = square(machine(), { volume: first });
    for (const value of then) bus.poke(NR22, value);
    return Math.max(...levels(bus, 2, 40, 1));
  };
  assert.equal(after(0x48, 0x48), 5, 'one more with every write');
  assert.equal(after(0x48, 0x48, 0x48, 0x48), 7);
  assert.equal(after(0xf8, 0x08), 0, 'and from 15 to 0');
  assert.equal(after(0x40, 0x40), 5);
  assert.equal(after(0x41, 0x41), 6, 'two more if it was to go down at some pace');
  assert.equal(after(0x49, 0x49), 4, 'none with a pace');
  assert.equal(after(0x41, 0x49), 10, 'the other direction turns it round');
});

// The channel with a wave of the game's own

function wave(bus, { loudness = 1, length = 8, bytes = [0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0xfe, 0xdc, 0xba, 0x98, 0x76, 0x54, 0x32, 0x10] } = {}) {
  bytes.forEach((byte, i) => bus.poke(WAVE + i, byte));
  bus.poke(NR30, 0x80);
  bus.poke(NR32, loudness << 5);
  bus.poke(NR33, (2048 - length) & 0xff);
  bus.poke(NR34, 0x80 | (2048 - length) >> 8);
  return bus;
}

test('the third channel plays the 32 steps of its memory in order', () => {
  const bus = wave(machine(), { length: 8 }); // two dots for each, so 4 cycles
  while (level(bus, 3) !== 1) pass(bus, 1);
  const up = Array.from({ length: 16 }, (_, i) => i), all = [...up, ...up.toReversed()];
  assert.deepEqual(levels(bus, 3, 64, 4), [...all.slice(1), ...all, 0]);
});

test('it can be played whole, by half, by a quarter or not at all', () => {
  for (const [loudness, shift] of [[0, 4], [1, 0], [2, 1], [3, 2]]) {
    const bus = wave(machine(), { loudness, bytes: Array(16).fill(0xdd) });
    pass(bus, 20);
    assert.equal(level(bus, 3), 13 >> shift);
  }
});

test('it starts with the second step, after what it played last', () => {
  const bus = wave(machine(), { length: 200 });
  assert.equal(level(bus, 3), 0);
  while (level(bus, 3) !== 9) pass(bus, 1);
  bus.poke(NR34, 0x87);
  assert.equal(level(bus, 3), 9);
  while (level(bus, 3) === 9) pass(bus, 1);
  assert.equal(level(bus, 3), 1);
});

test('its memory can be read while it plays: on the Color the byte that is being played', () => {
  const color = wave(machine(darkColorBus()), { length: 1024 }); // half a step for each 256 cycles
  while (level(color, 3) !== 5) pass(color, 1);
  assert.equal(hex(color.peek(WAVE)), '45');
  assert.equal(hex(color.peek(WAVE + 9)), '45');
  color.poke(WAVE + 9, 0x77);
  color.poke(NR30, 0x00);
  assert.equal(hex(color.peek(WAVE + 2)), '77');
  assert.equal(hex(color.peek(WAVE + 9)), 'dc');

  const first = wave(machine(), { length: 1024 });
  while (level(first, 3) !== 5) pass(first, 1);
  assert.equal(hex(first.peek(WAVE)), '45', 'on the first Game Boy only in the very cycle in which it is fetched');
  pass(first, 1);
  assert.equal(hex(first.peek(WAVE)), 'ff');
  first.poke(WAVE + 9, 0x77);
  first.poke(NR30, 0x00);
  assert.equal(hex(first.peek(WAVE + 2)), '45');
  assert.equal(hex(first.peek(WAVE + 9)), 'dc');
});

// The noise

/** The first bits of the noise, worked out as a row of numbers: each is made from two that came before. */
function noise(count, isShort) {
  let register = 0;
  return Array.from({ length: count }, () => {
    const next = ~(register ^ (register >> 1)) & 1;
    register = (register & 0x7fff) | (next << 15);
    if (isShort) register = (register & 0xff7f) | (next << 7);
    register >>= 1;
    return register & 1;
  });
}
function hiss(bus, how) {
  bus.poke(NR42, 0xf0);
  bus.poke(NR43, how);
  bus.poke(NR44, 0x80);
  return bus;
}

test('the noise is the row of bits of the original, long or short', () => {
  for (const how of [0x01, 0x09]) { // a bit every 4 cycles
    const bus = hiss(machine(), how);
    const heard = levels(bus, 4, 4000, 4).map((now) => now / 15), expected = noise(3990, how === 0x09);
    const at = heard.indexOf(1) - expected.indexOf(1);
    assert.ok(at >= 0 && at <= 2, `it begins ${at} late`);
    assert.deepEqual(heard.slice(at, at + 3990), expected);
  }
  const short = noise(1000, true);
  assert.deepEqual(short.slice(300, 427), short.slice(427, 554), 'the short one repeats after 127');
  assert.notDeepEqual(noise(554).slice(300, 427), noise(554).slice(427, 554));
});

test('the noise has 8 paces, each of which can be halved up to 13 times', () => {
  for (const [how, cycles] of [[0x00, 2], [0x01, 4], [0x03, 12], [0x07, 28], [0x10, 4], [0x23, 48], [0x71, 512]]) {
    const bus = hiss(machine(), how), wanted = noise(40).join('').match(/1+/)[0].length;
    assert.equal(runs(bus, 4, 40 * cycles).find(([now]) => now)[1], wanted * cycles, hex(how));
  }
  for (const how of [0xe0, 0xf0]) assert.deepEqual(new Set(levels(hiss(machine(), how), 4, 200, 997)).size, 1, 'and stands still after that');
});

test('the first bit of the noise comes one cycle late', () => {
  const bus = hiss(machine(), 0x11); // a bit lasts 8 cycles, and the 15th is the first that can be heard
  assert.equal(levels(bus, 4, 200, 1).indexOf(15), 15 * 8 + 1);
});

test('starting again begins the noise anew', () => {
  const bus = hiss(machine(), 0x01), first = levels(bus, 4, 200, 4);
  pass(bus, 1234);
  hiss(bus, 0x01);
  const again = levels(bus, 4, 200, 4);
  assert.equal(again.indexOf(15) - first.indexOf(15) <= 1, true);
  assert.deepEqual(again.slice(again.indexOf(15), 150), first.slice(first.indexOf(15), first.indexOf(15) + 150 - again.indexOf(15)));
});

// All of them

test('a channel that is off plays 0', () => {
  const bus = hiss(wave(square(machine())), 0x01);
  bus.poke(NR22, 0x00);
  bus.poke(NR30, 0x00);
  bus.poke(NR42, 0x00);
  for (const channel of [1, 2, 3, 4]) assert.deepEqual(new Set(levels(bus, channel, 100, 1)), new Set([0]));
});

test('on the Color a game can read what the channels are playing', () => {
  const bus = hiss(wave(square(machine(darkColorBus()), { volume: 0xa0 }), { bytes: Array(16).fill(0x77) }), 0x01);
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    pass(bus, 3);
    assert.equal(bus.peek(PCM12), level(bus, 1) | level(bus, 2) << 4);
    assert.equal(bus.peek(PCM34), level(bus, 3) | level(bus, 4) << 4);
    seen.add(hex(bus.peek(PCM12))).add(hex(bus.peek(PCM34)));
  }
  for (const value of ['a0', '00', 'f7', '07']) assert.ok(seen.has(value), value);
});

test('at double speed the sound is as fast as before', () => {
  const fast = darkColorBus();
  fast.poke(KEY1, 1);
  fast.switchSpeed();
  const bus = square(machine(fast), { length: 5, volume: 0xf1 });
  assert.deepEqual(runs(bus, 2, 400).map(([, long]) => long), Array(8).fill(2 * 20));
  pass(bus, 2 * FADE - 400);
  assert.equal(Math.max(...levels(bus, 2, 100, 1)), 14);
  pass(bus, 2 * FADE);
  assert.equal(Math.max(...levels(bus, 2, 100, 1)), 13);
});

test('on the Color the lengths do not survive switching the sound off, nor can they be set then', () => {
  const bus = machine(darkColorBus());
  bus.poke(NR21, 60);
  bus.poke(NR52, 0x00);
  bus.poke(NR21, 62);
  bus.poke(NR52, 0x80);
  bus.poke(NR22, 0xf0);
  bus.poke(NR24, 0xc0);
  pass(bus, 10 * 2 * STEP);
  assert.equal(bus.peek(NR52) & 0x02, 0x02);
  pass(bus, 54 * 2 * STEP);
  assert.equal(bus.peek(NR52) & 0x02, 0x00);
});
