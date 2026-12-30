import test from 'node:test';
import assert from 'node:assert/strict';
import { darkBus, IF } from './helpers-screen.js';
import { hex } from './helpers-cpu.js';

const P1 = 0xff00;
const DIRECTIONS = ['right', 'left', 'up', 'down'], ACTIONS = ['a', 'b', 'select', 'start']; // from bit 0 on
const ARROWS_ON = 0x20, ACTIONS_ON = 0x10, BOTH_ON = 0x00, NONE_ON = 0x30;

const chosen = (select, ...held) => {
  const bus = darkBus();
  bus.write(P1, select);
  for (const name of held) bus.buttons.press(name);
  return bus;
};
/** Whether the interrupt has been asked for, and no other one with it. */
const requested = (bus) => {
  const waiting = bus.peek(IF) & 0x1f;
  assert.ok(waiting === 0 || waiting === 0x10, `another interrupt: ${waiting}`);
  return waiting !== 0;
};

test('a pressed button reads as 0 in its own place, if its half is chosen', () => {
  DIRECTIONS.forEach((name, bit) => {
    assert.equal(hex(chosen(ARROWS_ON, name).read(P1)), hex(0xef ^ (1 << bit)), name);
    assert.equal(hex(chosen(ACTIONS_ON, name).read(P1)), 'df', name);
  });
  ACTIONS.forEach((name, bit) => {
    assert.equal(hex(chosen(ACTIONS_ON, name).read(P1)), hex(0xdf ^ (1 << bit)), name);
    assert.equal(hex(chosen(ARROWS_ON, name).read(P1)), 'ef', name);
  });
});

test('with both halves chosen the buttons of both show, with neither none does', () => {
  for (const names of [DIRECTIONS, ACTIONS]) names.forEach((name, bit) => assert.equal(hex(chosen(BOTH_ON, name).read(P1)), hex(0xcf ^ (1 << bit)), name));
  assert.equal(hex(chosen(BOTH_ON, 'left', 'start').read(P1)), 'c5');
  assert.equal(hex(chosen(BOTH_ON, 'left', 'b').read(P1)), 'cd', 'two buttons share a place');
  assert.equal(hex(chosen(NONE_ON, 'left', 'start').read(P1)), 'ff');
});

test('several buttons can be held, and each is let go on its own', () => {
  const bus = chosen(ACTIONS_ON, 'a', 'b', 'start');
  assert.equal(hex(bus.read(P1)), 'd4');
  bus.buttons.release('b');
  assert.equal(hex(bus.read(P1)), 'd6');
  bus.buttons.release('b');
  bus.buttons.press('a');
  assert.equal(hex(bus.read(P1)), 'd6', 'saying it twice changes nothing');
  bus.buttons.release('a');
  bus.buttons.release('start');
  assert.equal(hex(bus.read(P1)), 'df');
});

test('the game cannot write the buttons themselves', () => {
  const bus = chosen(ACTIONS_ON, 'a');
  bus.write(P1, 0xef);
  assert.equal(hex(bus.read(P1)), 'ef');
  bus.write(P1, 0x10);
  assert.equal(hex(bus.read(P1)), 'de');
});

test('pressing a button asks for an interrupt if the game can see it', () => {
  assert.equal(requested(chosen(ACTIONS_ON)), false);
  assert.equal(requested(chosen(ACTIONS_ON, 'start')), true);
  assert.equal(requested(chosen(ACTIONS_ON, 'up')), false);
  assert.equal(requested(chosen(BOTH_ON, 'up')), true);
  assert.equal(requested(chosen(NONE_ON, 'up', 'a')), false);
});

test('a second button while one is held asks for none, and neither does letting go', () => {
  const bus = chosen(ACTIONS_ON, 'a');
  bus.poke(IF, 0);
  bus.buttons.press('b');
  assert.equal(requested(bus), false);
  bus.buttons.release('a');
  bus.buttons.release('b');
  assert.equal(requested(bus), false);
  bus.buttons.press('b');
  assert.equal(requested(bus), true);
});

test('choosing the half of a button that is held asks for an interrupt too', () => {
  const bus = chosen(NONE_ON, 'a');
  bus.write(P1, ARROWS_ON);
  assert.equal(requested(bus), false);
  bus.write(P1, ACTIONS_ON);
  assert.equal(requested(bus), true);
});

test('an unknown button is refused', () => {
  assert.throws(() => darkBus().buttons.press('x'), /no button "x"/);
  assert.throws(() => darkBus().buttons.release('toString'), /no button "toString"/);
});
