import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCartridge, send } from './helpers-cartridge.js';

const SECOND = 1024 * 1024; // machine cycles
const NAMES = { seconds: 0x08, minutes: 0x09, hours: 0x0a, days: 0x0b, control: 0x0c };

const latch = (cartridge) => send(cartridge, [0x6000, 0], [0x6000, 1]);
const pick = (cartridge, name) => send(cartridge, [0x4000, NAMES[name]]);
/** What a game reads after it has asked for the time. */
function time(cartridge) {
  latch(cartridge);
  return Object.keys(NAMES).map((name) => { pick(cartridge, name); return cartridge.read(0xa000); });
}
function set(cartridge, values) {
  for (const [name, value] of Object.entries(values)) { pick(cartridge, name); send(cartridge, [0xa000, value]); }
}
const pass = (cartridge, cycles) => { for (let i = 0; i < cycles; i++) cartridge.clock.tick(); };

function clockCartridge(values = {}) {
  const cartridge = makeCartridge({ type: 0x10, ramCode: 3 });
  send(cartridge, [0x0000, 0x0a]);
  set(cartridge, values);
  return cartridge;
}

test('the clock starts at zero and counts a second in 1048576 machine cycles', () => {
  const cartridge = clockCartridge();
  assert.deepEqual(time(cartridge), [0, 0, 0, 0, 0]);
  pass(cartridge, SECOND - 1);
  assert.deepEqual(time(cartridge), [0, 0, 0, 0, 0]);
  pass(cartridge, 1);
  assert.deepEqual(time(cartridge), [1, 0, 0, 0, 0]);
  pass(cartridge, SECOND);
  assert.deepEqual(time(cartridge), [2, 0, 0, 0, 0]);
  pass(cartridge, SECOND - 1);
  assert.deepEqual(time(cartridge), [2, 0, 0, 0, 0], 'every second has the same length');
});

test('every number of days up to 511 is reached', () => {
  const lastSecond = { seconds: 59, minutes: 59, hours: 23 };
  for (const days of [15, 63, 255, 257, 510]) {
    const cartridge = clockCartridge({ ...lastSecond, days: days & 0xff, control: days >> 8 });
    pass(cartridge, SECOND);
    assert.deepEqual(time(cartridge), [0, 0, 0, (days + 1) & 0xff, (days + 1) >> 8]);
  }
});

test('the two parts of the days are set apart from each other', () => {
  const cartridge = clockCartridge({ days: 0xff, control: 0x01 });
  set(cartridge, { days: 0x00 });
  assert.deepEqual(time(cartridge), [0, 0, 0, 0, 1]);
  set(cartridge, { days: 0x12, control: 0x00 });
  assert.deepEqual(time(cartridge), [0, 0, 0, 0x12, 0]);
});

test('seconds, minutes, hours and days carry over', () => {
  const after = (values) => { const c = clockCartridge(values); pass(c, SECOND); return time(c); };
  assert.deepEqual(after({ seconds: 58 }), [59, 0, 0, 0, 0]);
  assert.deepEqual(after({ seconds: 59 }), [0, 1, 0, 0, 0]);
  assert.deepEqual(after({ seconds: 59, minutes: 59 }), [0, 0, 1, 0, 0]);
  assert.deepEqual(after({ seconds: 59, minutes: 59, hours: 23 }), [0, 0, 0, 1, 0]);
  assert.deepEqual(after({ seconds: 59, minutes: 59, hours: 23, days: 255 }), [0, 0, 0, 0, 1]);
});

test('after 511 days the count starts again and leaves a mark, which stays until the game removes it', () => {
  const cartridge = clockCartridge({ seconds: 59, minutes: 59, hours: 23, days: 255, control: 1 });
  pass(cartridge, SECOND);
  assert.deepEqual(time(cartridge), [0, 0, 0, 0, 0x80]);
  set(cartridge, { seconds: 59, minutes: 59, hours: 23 });
  pass(cartridge, SECOND);
  assert.deepEqual(time(cartridge), [0, 0, 0, 1, 0x80]);
  set(cartridge, { control: 0 });
  assert.deepEqual(time(cartridge), [0, 0, 0, 1, 0]);
});

test('impossible values count on to the end of their bits, without a carry', () => {
  const after = (values) => { const c = clockCartridge(values); pass(c, SECOND); return time(c); };
  assert.deepEqual(after({ seconds: 60 }), [61, 0, 0, 0, 0]);
  assert.deepEqual(after({ seconds: 63 }), [0, 0, 0, 0, 0]);
  assert.deepEqual(after({ seconds: 59, minutes: 63 }), [0, 0, 0, 0, 0]);
  assert.deepEqual(after({ seconds: 59, minutes: 59, hours: 24 }), [0, 0, 25, 0, 0]);
  assert.deepEqual(after({ seconds: 59, minutes: 59, hours: 31 }), [0, 0, 0, 0, 0]);
});

test('only the bits that exist are kept', () => {
  const cartridge = clockCartridge({ control: 0xff, seconds: 0xff, minutes: 0xff, hours: 0xff, days: 0xff });
  assert.deepEqual(Object.keys(NAMES).map((name) => { pick(cartridge, name); return cartridge.read(0xa000); }), [0x3f, 0x3f, 0x1f, 0xff, 0xc1]);
  assert.deepEqual(time(cartridge), [0x3f, 0x3f, 0x1f, 0xff, 0xc1]);
});

test('the time that a game reads stands still until it asks again with 0 and then 1', () => {
  const cartridge = clockCartridge();
  latch(cartridge);
  pass(cartridge, SECOND);
  pick(cartridge, 'seconds');
  assert.equal(cartridge.read(0xa000), 0);
  send(cartridge, [0x6000, 1]);
  assert.equal(cartridge.read(0xa000), 0, 'a 1 without a 0 before it');
  send(cartridge, [0x6000, 0]);
  assert.equal(cartridge.read(0xa000), 0, 'only the 0');
  send(cartridge, [0x7fff, 1]);
  assert.equal(cartridge.read(0xa000), 1);
  pass(cartridge, SECOND);
  send(cartridge, [0x6000, 0], [0x6000, 2], [0x6000, 1]);
  assert.equal(cartridge.read(0xa000), 1, 'something else in between');
});

test('a 1 as the very first value copies nothing', () => {
  const cartridge = clockCartridge();
  pass(cartridge, SECOND);
  pick(cartridge, 'seconds');
  send(cartridge, [0x6000, 1]);
  assert.equal(cartridge.read(0xa000), 0);
});

test('a value that a game sets can be read at once', () => {
  const cartridge = clockCartridge();
  latch(cartridge);
  pick(cartridge, 'minutes');
  send(cartridge, [0xa000, 42]);
  assert.equal(cartridge.read(0xa000), 42);
  assert.equal(cartridge.read(0xbfff), 42, 'at every address of the window');
});

test('setting the seconds starts a new second; setting anything else does not', () => {
  const cartridge = clockCartridge();
  pass(cartridge, SECOND - 1);
  set(cartridge, { seconds: 10 });
  pass(cartridge, SECOND - 1);
  assert.equal(time(cartridge)[0], 10);
  set(cartridge, { minutes: 1, hours: 1, days: 1, control: 0 });
  pass(cartridge, 1);
  assert.deepEqual(time(cartridge), [11, 1, 1, 1, 0]);
});

test('a stopped clock stands still and goes on in the middle of the second', () => {
  const cartridge = clockCartridge();
  pass(cartridge, SECOND - 1);
  set(cartridge, { control: 0x40 });
  pass(cartridge, 2 * SECOND);
  assert.deepEqual(time(cartridge), [0, 0, 0, 0, 0x40]);
  set(cartridge, { control: 0 });
  pass(cartridge, 1);
  assert.deepEqual(time(cartridge), [1, 0, 0, 0, 0]);
});

test('the clock is hidden together with the RAM, but goes on', () => {
  const cartridge = clockCartridge({ seconds: 5 });
  send(cartridge, [0x0000, 0x00]);
  pick(cartridge, 'seconds');
  assert.equal(cartridge.read(0xa000), 0xff);
  send(cartridge, [0xa000, 0x33]);
  pass(cartridge, SECOND);
  send(cartridge, [0x0000, 0x0a]);
  assert.equal(time(cartridge)[0], 6);
});

test('the clock and the RAM do not get into each other', () => {
  const cartridge = clockCartridge();
  send(cartridge, [0x4000, 2], [0xa000, 0x77]);
  set(cartridge, { seconds: 9, days: 3, control: 0x41 });
  send(cartridge, [0x4000, 2]);
  assert.equal(cartridge.read(0xa000), 0x77);
  for (const value of [0x07, 0x0d, 0x0f]) {
    send(cartridge, [0x4000, value], [0xa000, 0x12]);
    if (value > 0x0c) assert.equal(cartridge.read(0xa000), 0xff, `nothing at ${value}`);
  }
  send(cartridge, [0x4000, 0xf8]);
  assert.equal(cartridge.read(0xa000), 9, 'only the lower half of the number counts');
  assert.deepEqual(time(cartridge), [9, 0, 0, 3, 0x41]);
});
