import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL, machineWith } from './helpers.js';

const keys = (...numbers) => numbers.reduce((mask, n) => mask | (1 << n), 0);
const press = (m, mask) => { m.wish = { ...m.wish, keys: mask }; };

test('a frame has as many instructions as the speed says', () => {
  const m = machineWith([0x7001, 0x1200], { speed: 10 });
  m.runFrame();
  assert.equal(m.v[0], 5);
  assert.equal(m.frame, 1);
  assert.equal(m.time, 10);
  m.wish = { ...m.wish, speed: 20 };
  m.runFrame();
  assert.equal(m.v[0], 15);
});
test('steps and frames go together', () => {
  const m = machineWith([0x7001, 0x1200], { speed: 3 });
  m.step(); m.step();
  assert.equal(m.atFrameStart, false);
  m.runFrame();
  assert.equal(m.atFrameStart, true);
  assert.equal(m.time, 3);
});
test('both timers count down once in a frame and stop at zero', () => {
  const m = machineWith([0x6003, 0xf015, 0xf018, 0x1206], { speed: 10, machine: 'xochip' });
  const seen = [];
  for (let i = 0; i < 5; i++) { m.runFrame(); seen.push([m.delay, m.sound]); }
  assert.deepEqual(seen, [[3, 3], [2, 2], [1, 1], [0, 0], [0, 0]]);
});
test('a program can read the delay timer', () => {
  const m = machineWith([0x6009, 0xf015, 0xf107, 0x1204], { speed: 10 });
  m.runFrame(); m.runFrame();
  assert.equal(m.v[1], 8);
});
test('on the original a sound of length 1 is not heard', () => {
  const heard = (machine, length) => { const m = machineWith([0x6000 | length, 0xf018, 0x1204], { machine, speed: 5 }); m.runFrame(); return m.sounds; };
  assert.deepEqual(ALL.map((machine) => heard(machine, 1)), [false, true, true, true]);
  assert.deepEqual(ALL.map((machine) => heard(machine, 2)), [true, true, true, true]);
  assert.equal(heard('chip8', 0), false);
});

test('on the original every sprite waits for the next frame', () => {
  const draws = (machine, first) => {
    const m = machineWith([first, 0xd001, 0x7201, 0x1202], { machine, speed: 100 });
    for (let i = 0; i < 10; i++) m.runFrame();
    return m.v[2];
  };
  const about = (value, wanted) => assert.ok(Math.abs(value - wanted) <= 1, `${value}, not ${wanted}`);
  about(draws('chip8', 0x6000), 9);
  about(draws('hp48', 0x00fe), 9);
  assert.ok(draws('hp48', 0x00ff) > 50);
  assert.ok(draws('superchip', 0x00fe) > 50);
  assert.ok(draws('xochip', 0x00fe) > 50);
});

test('the skips look at the keys', () => {
  const pc = (word, mask, v = 5) => { const m = machineWith([0x6000 | v, word]); press(m, mask); m.step(); m.step(); return m.pc; };
  assert.equal(pc(0xe09e, keys(5)), 0x206);
  assert.equal(pc(0xe09e, keys(4, 6)), 0x204);
  assert.equal(pc(0xe0a1, keys(5)), 0x204);
  assert.equal(pc(0xe0a1, 0), 0x206);
  assert.equal(pc(0xe09e, keys(15), 0xff), 0x206);
});
test('keys change only between two frames', () => {
  const m = machineWith([0xe09e, 0x1200], { speed: 10 });
  m.step();
  press(m, keys(0));
  m.step();
  assert.equal(m.held, 0);
  m.runFrame(); m.step();
  assert.equal(m.held, 1);
});
test('waiting for a key takes one that is pressed anew, when it is let go', () => {
  const m = machineWith([0xf30a, 0x1202], { speed: 10 });
  press(m, keys(2)); m.runFrame();
  assert.equal(m.pc, 0x200);
  press(m, keys(2, 7)); m.runFrame();
  press(m, keys(7)); m.runFrame();
  assert.equal(m.pc, 0x200, 'the key that was held already does not count');
  press(m, keys(7, 9)); m.runFrame();
  assert.equal(m.pc, 0x200);
  press(m, keys(9)); m.runFrame();
  assert.equal(m.v[3], 7);
  assert.equal(m.pc, 0x202);
});
test('key 0 can be waited for like any other', () => {
  const m = machineWith([0x6105, 0xf10a, 0x1204], { speed: 4 });
  const frames = [0, 1, 1, 2, 2].map((keys) => { m.wish = { ...m.wish, keys }; for (let i = 0; i < 4; i++) m.step(); return m.v[1]; });
  assert.deepEqual(frames, [5, 5, 5, 0, 0], 'pressing another key meanwhile changes nothing');
});
test('timers go on while a program waits for a key', () => {
  const m = machineWith([0x6009, 0xf015, 0xf30a], { speed: 10 });
  for (let i = 0; i < 4; i++) m.runFrame();
  assert.equal(m.delay, 6);
});
test('two waits after each other need two keys', () => {
  const m = machineWith([0xf30a, 0xf40a, 0x1204], { speed: 10 });
  m.runFrame();
  for (const mask of [keys(1), 0]) { press(m, mask); m.runFrame(); }
  assert.equal(m.pc, 0x202);
  for (const mask of [keys(8), 0]) { press(m, mask); m.runFrame(); }
  assert.deepEqual([m.v[3], m.v[4]], [1, 8]);
});
test('the machine remembers which keys the program has asked about', () => {
  const m = machineWith([0x6005, 0xe09e, 0x6009, 0xe0a1, 0x1208, 0x1208], { speed: 10 });
  m.runFrame();
  assert.equal(m.asked, keys(5, 9));
  const all = machineWith([0xf00a]); all.runFrame();
  assert.equal(all.asked, 0xffff);
});

test('a moment can be kept and put back, and everything goes on alike', () => {
  const words = [0xc0ff, 0xc13f, 0xf029, 0xd015, 0xa300, 0xf155, 0x7201, 0xf218, 0x2212, 0xe09e, 0x00ee];
  for (const machine of ALL) {
    const m = machineWith([...words.slice(0, 8), 0x2214, 0x1200, 0xe09e, 0x00ee, 0x00ee], { machine, speed: 7 });
    for (let i = 0; i < 5; i++) m.runFrame();
    m.step(); m.step();
    const kept = m.save();
    const goOn = () => { for (let i = 0; i < 40; i++) { press(m, i % 3 ? 0 : 0xffff); m.runFrame(); } return JSON.stringify(m.save(), (_, v) => (ArrayBuffer.isView(v) ? [...v] : v)); };
    const first = goOn();
    m.load(kept);
    assert.equal(goOn(), first, machine);
  }
});
