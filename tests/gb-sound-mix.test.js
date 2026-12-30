import test from 'node:test';
import assert from 'node:assert/strict';
import { darkBus, darkColorBus, pass, KEY1 } from './helpers-screen.js';

// What comes out for the two ears: 65536 pairs of numbers in a second.

const NR21 = 0xff16, NR22 = 0xff17, NR23 = 0xff18, NR24 = 0xff19, NR30 = 0xff1a, NR50 = 0xff24, NR51 = 0xff25, NR52 = 0xff26;
const CYCLES = 16; // for each pair

function machine(bus = darkBus()) {
  bus.poke(NR52, 0x00);
  bus.poke(NR52, 0x80);
  bus.poke(NR50, 0x77);
  bus.poke(NR51, 0xff);
  bus.sound.take();
  return bus;
}
/** The second channel, with a wave of 32 pairs. */
function play(bus, volume = 0xf0) {
  bus.poke(NR21, 0x80);
  bus.poke(NR22, volume);
  bus.poke(NR23, 0xc0);
  bus.poke(NR24, 0x87);
  return bus;
}
/** What the next so many pairs sound like, for each ear: how far it is from the lowest to the highest. */
function swing(bus, pairs = 256) {
  bus.sound.take();
  pass(bus, pairs * CYCLES);
  const samples = bus.sound.take();
  return [0, 1].map((ear) => { const own = samples.filter((_, i) => i % 2 === ear); return Math.max(...own) - Math.min(...own); });
}
const near = (now, wanted, message) => now.forEach((value, i) => assert.ok(Math.abs(value - wanted[i]) <= wanted[i] * 0.05, `${message ?? ''} ${now} is not ${wanted}`));

test('there are 65536 pairs in a second, at double speed too', () => {
  const bus = machine();
  pass(bus, 1000 * CYCLES);
  assert.equal(bus.sound.take().length, 2000);
  assert.equal(bus.sound.take().length, 0, 'they are handed out once');

  const fast = darkColorBus();
  fast.poke(KEY1, 1);
  fast.switchSpeed();
  machine(fast);
  pass(fast, 1000 * CYCLES);
  assert.equal(fast.sound.take().length, 1000);
});

test('when nobody takes them, the last ones are dropped', () => {
  const bus = play(machine());
  pass(bus, 20000 * CYCLES);
  const first = bus.sound.take().length;
  assert.ok(first >= 4096 && first <= 32768);
  pass(bus, 10 * CYCLES);
  assert.equal(bus.sound.take().length, 20);
});

test('one channel at its loudest makes a quarter of the whole swing', () => {
  for (const volume of [15, 8, 1]) {
    const bus = play(machine(), volume << 4);
    pass(bus, 100000);
    near(swing(bus), [0.5 * volume / 15, 0.5 * volume / 15]);
  }
});

test('the game decides in which ear a channel plays, and how loud each ear is', () => {
  for (const [ears, wanted] of [[0x02, [0, 0.5]], [0x20, [0.5, 0]], [0x22, [0.5, 0.5]], [0xdd, [0, 0]]]) {
    const bus = play(machine());
    bus.poke(NR51, ears);
    pass(bus, 100000);
    near(swing(bus), wanted, ears.toString(16));
  }
  const bus = play(machine());
  bus.poke(NR50, 0x31);
  pass(bus, 100000);
  near(swing(bus), [0.5 * 4 / 8, 0.5 * 2 / 8]);
});

test('without a playing channel it becomes silent', () => {
  const bus = play(machine());
  swing(bus);
  bus.poke(NR52, 0x00);
  pass(bus, 400000);
  bus.sound.take();
  pass(bus, 1000);
  assert.ok(bus.sound.take().every((value) => Math.abs(value) < 1e-3));
});

test('a level that stays is not heard for long, as on the original', () => {
  const bus = machine();
  pass(bus, 100000);
  bus.sound.take();
  bus.poke(NR30, 0x80); // the channel is not started, but its converter is on
  pass(bus, 2 * CYCLES);
  for (const begin of bus.sound.take().slice(-2)) assert.ok(Math.abs(begin) > 0.2, `${begin}`);
  pass(bus, 200000);
  bus.sound.take();
  pass(bus, CYCLES);
  for (const end of bus.sound.take()) assert.ok(Math.abs(end) < 0.01, `${end}`);
  bus.poke(NR30, 0x00); // and the way back is as far, to the other side
  pass(bus, 2 * CYCLES);
  const back = bus.sound.take().slice(-2);
  assert.ok(Math.abs(Math.abs(back[0]) - 0.25) < 0.01 && back[0] === back[1], `${back}`);
});

test('a tone that is too high to be heard becomes an even level', () => {
  const bus = machine();
  play(bus);
  bus.poke(NR23, 0xff); // four waves in a pair and a half
  bus.poke(NR24, 0x87);
  pass(bus, 200000);
  assert.ok(swing(bus)[0] < 0.3);
});
