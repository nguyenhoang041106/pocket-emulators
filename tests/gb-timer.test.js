import test from 'node:test';
import assert from 'node:assert/strict';
import { darkBus, pass, IF } from './helpers-screen.js';

const DIV = 0xff04, TIMA = 0xff05, TMA = 0xff06, TAC = 0xff07;
const CYCLES = { 0x04: 256, 0x05: 4, 0x06: 16, 0x07: 64 }; // between two counts, for each setting

/** A machine whose divider has just been set to 0, with the timer set up. */
function timed({ tac = 0x00, tima = 0x00, tma = 0x00 } = {}) {
  const bus = darkBus();
  bus.poke(TAC, 0x00);
  bus.poke(DIV, 0);
  bus.poke(TMA, tma);
  bus.poke(TIMA, tima);
  bus.poke(TAC, tac);
  bus.poke(IF, 0);
  return bus;
}
/** Whether the interrupt has been asked for, and no other one with it. */
const requested = (bus) => {
  const waiting = bus.peek(IF) & 0x1f;
  assert.ok(waiting === 0 || waiting === 0x04, `another interrupt: ${waiting}`);
  return waiting !== 0;
};
/** What the timer shows after each of the next cycles. */
const course = (bus, cycles) => Array.from({ length: cycles }, () => { bus.idle(); return bus.peek(TIMA); });

test('the divider counts up every 64 cycles and starts again after 255', () => {
  const bus = timed();
  pass(bus, 63);
  assert.equal(bus.peek(DIV), 0);
  pass(bus, 1);
  assert.equal(bus.peek(DIV), 1);
  pass(bus, 64 * 254);
  assert.equal(bus.peek(DIV), 255);
  pass(bus, 64);
  assert.equal(bus.peek(DIV), 0);
});

test('writing any value to the divider sets it to 0, with the part that does not show', () => {
  const bus = timed();
  pass(bus, 64 * 5 + 60);
  bus.write(DIV, 0x77);
  assert.equal(bus.peek(DIV), 0);
  pass(bus, 63);
  assert.equal(bus.peek(DIV), 0);
  pass(bus, 1);
  assert.equal(bus.peek(DIV), 1);
});

test('the divider starts where the start-up program leaves it', () => {
  const bus = darkBus();
  assert.equal(bus.peek(DIV), 0xab);
  pass(bus, 12);
  assert.equal(bus.peek(DIV), 0xab);
  pass(bus, 1);
  assert.equal(bus.peek(DIV), 0xac);
});

test('the timer has four speeds', () => {
  for (const [tac, cycles] of Object.entries(CYCLES)) {
    const bus = timed({ tac: Number(tac) });
    pass(bus, cycles - 1);
    assert.equal(bus.peek(TIMA), 0, tac);
    pass(bus, 1);
    assert.equal(bus.peek(TIMA), 1, tac);
    pass(bus, cycles * 9);
    assert.equal(bus.peek(TIMA), 10, tac);
    assert.equal(requested(bus), false);
  }
});

test('the timer stands still while it is off', () => {
  for (const tac of [0, 1, 2, 3]) {
    const bus = timed({ tac, tima: 0x12 });
    pass(bus, 2000);
    assert.equal(bus.peek(TIMA), 0x12);
  }
});

test('after 255 the timer shows 0 for one cycle, then starts again from TMA and asks for its interrupt', () => {
  const bus = timed({ tac: 0x05, tima: 0xff, tma: 0x42 });
  assert.deepEqual(course(bus, 3), [0xff, 0xff, 0xff]);
  assert.deepEqual(course(bus, 1), [0x00]);
  assert.equal(requested(bus), false);
  assert.deepEqual(course(bus, 1), [0x42]);
  assert.equal(requested(bus), true);
  assert.deepEqual(course(bus, 3), [0x42, 0x42, 0x43]);
});

test('the interrupt is asked for once each time', () => {
  const bus = timed({ tac: 0x05, tima: 0xff, tma: 0xfe });
  pass(bus, 5);
  bus.poke(IF, 0);
  pass(bus, 7);
  assert.equal(requested(bus), false);
  pass(bus, 1);
  assert.equal(requested(bus), true);
});

/** Lets `cycles` pass and then writes in the cycle after them. */
const writeAfter = (cycles, address, value) => {
  const bus = timed({ tac: 0x05, tima: 0xff, tma: 0x42 });
  pass(bus, cycles);
  bus.write(address, value);
  return bus;
};

test('writing to the timer in the cycle in which it shows 0 stops the new start', () => {
  const bus = writeAfter(3, TIMA, 0x99);
  assert.deepEqual(course(bus, 4), [0x99, 0x99, 0x99, 0x9a]);
  assert.equal(requested(bus), false);
});

test('writing to the timer in the cycle of the new start does nothing', () => {
  const bus = writeAfter(4, TIMA, 0x99);
  assert.equal(bus.peek(TIMA), 0x42);
  assert.equal(requested(bus), true);
  assert.equal(writeAfter(5, TIMA, 0x99).peek(TIMA), 0x99, 'one cycle later it counts');
});

test('writing to TMA in the cycle of the new start reaches the timer as well', () => {
  assert.equal(writeAfter(3, TMA, 0x99).peek(TIMA), 0x00);
  assert.deepEqual(course(writeAfter(3, TMA, 0x99), 1), [0x99]);
  assert.equal(writeAfter(4, TMA, 0x99).peek(TIMA), 0x99);
  assert.equal(writeAfter(5, TMA, 0x99).peek(TIMA), 0x42);
});

test('setting the divider to 0 counts once if it is in the second half of a step', () => {
  for (const [tac, cycles] of Object.entries(CYCLES)) {
    for (const [wait, expected] of [[cycles / 2 - 2, 0], [cycles / 2 - 1, 1], [cycles - 2, 1]]) {
      const bus = timed({ tac: Number(tac) });
      pass(bus, wait);
      bus.write(DIV, 0);
      assert.equal(bus.peek(TIMA), expected, `${tac}, ${wait}`);
      pass(bus, cycles - 1);
      assert.equal(bus.peek(TIMA), expected, `${tac}, ${wait}: a full step begins`);
    }
  }
});

test('that extra count can end the timer as well', () => {
  const bus = timed({ tac: 0x05, tima: 0xff, tma: 0x42 });
  pass(bus, 1);
  bus.write(DIV, 0);
  assert.equal(bus.peek(TIMA), 0x00);
  pass(bus, 1);
  assert.deepEqual([bus.peek(TIMA), requested(bus)], [0x42, true]);
});

test('switching the timer off or to another speed counts once if its signal falls', () => {
  // The example of Pan Docs, where the divider stands at 3ff0, counted in machine cycles.
  const change = (from, to) => {
    const bus = timed({ tac: from, tima: 0x20 });
    bus.timer.counter = 0x3ff0 << 2;
    bus.poke(TAC, to);
    return bus.peek(TIMA) - 0x20;
  };
  assert.deepEqual([0x04, 0x05, 0x06, 0x07].map((to) => change(0x04, to)), [0, 1, 1, 0]);
  assert.deepEqual([0x04, 0x05, 0x06, 0x07].map((to) => change(0x05, to)), [0, 0, 0, 0]);
  assert.deepEqual([change(0x04, 0x00), change(0x05, 0x01), change(0x00, 0x04)], [1, 0, 0]);
});

test('the divider and the timer go on while the screen is on, and with every kind of access', () => {
  const bus = timed({ tac: 0x05 });
  bus.poke(0xff40, 0x91);
  for (let i = 0; i < 4; i++) { bus.read(0xc000); bus.write(0xc000, 1); bus.idle(); }
  assert.equal(bus.peek(TIMA), 3);
});
