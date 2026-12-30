import test from 'node:test';
import assert from 'node:assert/strict';
import { darkBus, pass, IF } from './helpers-screen.js';
import { hex } from './helpers-cpu.js';

const SB = 0xff01, SC = 0xff02, DIV = 0xff04;
const BIT = 128; // machine cycles for each of the eight bits

/** A machine that has just begun to send a byte. */
function sending(control, byte = 0x00) {
  const bus = darkBus();
  bus.poke(DIV, 0);
  bus.poke(SB, byte);
  bus.poke(SC, control);
  return bus;
}
/** Whether the interrupt has been asked for, and no other one with it. */
const requested = (bus) => {
  const waiting = bus.peek(IF) & 0x1f;
  assert.ok(waiting === 0 || waiting === 0x08, `another interrupt: ${waiting}`);
  return waiting !== 0;
};

test('without another Game Boy a byte is sent and ff comes back', () => {
  const bus = sending(0x81, 0x35);
  pass(bus, 8 * BIT - 1);
  assert.deepEqual([hex(bus.peek(SC)), requested(bus)], ['ff', false]);
  pass(bus, 1);
  assert.deepEqual([hex(bus.peek(SB)), hex(bus.peek(SC)), requested(bus)], ['ff', '7f', true]);
});

test('the byte moves out bit by bit', () => {
  const bus = sending(0x81, 0x00);
  const seen = [];
  for (let i = 0; i < 8; i++) { pass(bus, BIT); seen.push(hex(bus.peek(SB))); }
  assert.deepEqual(seen, ['01', '03', '07', '0f', '1f', '3f', '7f', 'ff']);
});

test('nothing more is sent afterwards', () => {
  const bus = sending(0x81);
  pass(bus, 8 * BIT);
  bus.poke(IF, 0);
  bus.poke(SB, 0x12);
  pass(bus, 20 * BIT);
  assert.deepEqual([hex(bus.peek(SB)), requested(bus)], ['12', false]);
});

test('a game that waits for the other Game Boy to begin waits for ever', () => {
  const bus = sending(0x80, 0x35);
  pass(bus, 100 * BIT);
  assert.deepEqual([hex(bus.peek(SB)), hex(bus.peek(SC)), requested(bus)], ['35', 'fe', false]);
});

test('nothing is on its way at the start', () => {
  const bus = darkBus();
  pass(bus, 20 * BIT);
  assert.equal(requested(bus), false);
});

test('nothing is sent before the game asks for it, and it can change its mind', () => {
  const quiet = sending(0x01, 0x35);
  pass(quiet, 20 * BIT);
  assert.equal(hex(quiet.peek(SB)), '35');
  const bus = sending(0x81, 0x00);
  pass(bus, 3 * BIT);
  bus.poke(SC, 0x01);
  pass(bus, 20 * BIT);
  assert.deepEqual([hex(bus.peek(SB)), requested(bus)], ['07', false]);
});

test('asking again begins with the first bit', () => {
  const bus = sending(0x81, 0x00);
  pass(bus, 3 * BIT);
  bus.poke(SC, 0x81);
  pass(bus, 7 * BIT);
  assert.equal(requested(bus), false);
  pass(bus, BIT);
  assert.equal(requested(bus), true);
});
