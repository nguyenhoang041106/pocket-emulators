import assert from 'node:assert/strict';
import test from 'node:test';
import { History } from '../src/shared/history.js';
import { ALL, machineWith } from './helpers.js';

// Draws at random places, moves with the keys and changes its memory.
const PROGRAM = [0xc03f, 0xc11f, 0xc20f, 0xf229, 0xd015, 0xa300, 0xf31e, 0x7307, 0xf255, 0xe09e, 0x7401, 0x221a, 0x1200, 0x7501, 0x00ee];
const look = (m) => JSON.stringify(m.save(), (_, v) => (ArrayBuffer.isView(v) ? [...v] : v));
const wish = (frame) => ({ keys: (frame * 2654435761) >>> 20 & 0xffff, speed: 5 + frame % 3 });

function played(machine, frames, options) {
  const m = machineWith(PROGRAM, { machine }), history = new History(m, options), seen = [look(m)];
  for (let f = 0; f < frames; f++) { history.runFrame(wish(f)); seen.push(look(m)); }
  return { m, history, seen };
}

for (const machine of ALL) {
  test(`going back one frame at a time shows every moment again (${machine})`, () => {
    const { m, history, seen } = played(machine, 100, { every: 16 });
    for (let f = 99; f >= 0; f--) { assert.ok(history.back(1)); assert.equal(look(m), seen[f], `frame ${f}`); }
    assert.equal(history.back(1), false);
    assert.equal(look(m), seen[0]);
  });
}
test('going back a step at a time, also across frames', () => {
  const m = machineWith(PROGRAM, { machine: 'superchip' }), history = new History(m, { every: 4 }), seen = [look(m)];
  while (m.frame < 20) { history.step(wish(m.frame)); seen.push(look(m)); }
  for (let t = seen.length - 2; t >= 0; t--) { assert.ok(history.stepBack()); assert.equal(look(m), seen[t], `step ${t}`); }
  assert.equal(history.stepBack(), false);
});
test('after going back, a new way can be taken, and gone back on', () => {
  const { m, history, seen } = played('xochip', 50, { every: 8 });
  history.back(23);
  assert.equal(look(m), seen[27]);
  const other = [];
  for (let f = 0; f < 30; f++) { history.runFrame({ keys: 0xffff, speed: 9 }); other.push(look(m)); }
  assert.notEqual(other[5], seen[33]);
  history.back(10); assert.equal(look(m), other[19]);
  history.back(19); assert.equal(look(m), other[0]);
  history.back(1); assert.equal(look(m), seen[27]);
  history.back(20); assert.equal(look(m), seen[7]);
});
test('only as much is kept as was asked for', () => {
  const { m, history, seen } = played('chip8', 200, { every: 10, keep: 50 });
  assert.equal(history.back(1000), true);
  assert.ok(m.frame >= 140 && m.frame <= 150, `${m.frame}`);
  assert.equal(look(m), seen[m.frame]);
  assert.equal(history.frames, 0);
});
test('it says how many frames it can go back', () => {
  const { history } = played('chip8', 30, { every: 10 });
  assert.equal(history.frames, 30);
  history.back(7);
  assert.equal(history.frames, 23);
});
test('a change from outside is part of the history once it has been marked', () => {
  const { m, history } = played('superchip', 25, { every: 10 });
  history.step(wish(25)); history.step(wish(25));
  const before = look(m);
  m.v[4] = 0x77; m.memory[0x300] = 9;
  history.mark();
  const after = look(m);
  for (let f = 0; f < 5; f++) history.runFrame(wish(f));
  const end = look(m), { time } = m;
  history.goTo(time - 1); history.step(m.wish);
  assert.equal(look(m), end);
  while (m.time > JSON.parse(after).time) history.stepBack();
  assert.equal(look(m), after);
  history.stepBack(); history.step(m.wish);
  assert.equal(look(m), before);
});
test('a frame can be left where a question is answered with yes', () => {
  const m = machineWith(PROGRAM, { machine: 'superchip' }), history = new History(m);
  assert.equal(history.runFrame({ keys: 0, speed: 30 }, () => m.pc === 0x20a), true);
  assert.equal(m.pc, 0x20a);
  assert.equal(m.time, 5);
  assert.equal(history.runFrame({ keys: 0, speed: 30 }, () => m.pc === 0x20a), true, 'the same place counts again the next time round');
  assert.equal(m.time, 20);
  assert.equal(history.runFrame({ keys: 0, speed: 30 }, () => false), false);
  assert.equal(m.time, 30);
});
test('it finds the last time that something was so', () => {
  const { m, history } = played('superchip', 60, { every: 7 });
  const now = m.time;
  assert.equal(history.findBack(() => m.pc === 0x20a), true);
  assert.equal(m.pc, 0x20a);
  const found = m.time;
  assert.ok(found < now && found > now - 16);
  assert.equal(history.findBack(() => m.pc === 0x20a), true);
  assert.ok([14, 15].includes(found - m.time));
  const here = look(m);
  assert.equal(history.findBack(() => m.pc === 0x999), false);
  assert.equal(look(m), here, 'nothing found, nothing moved');
});
