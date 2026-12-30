import assert from 'node:assert/strict';
import test from 'node:test';
import { SMALL_AT, LARGE_AT } from '../src/chip8/font.js';
import { ALL, machineWith, ran } from './helpers.js';

const each = (name, machines, check) => { for (const machine of machines) test(`${name} (${machine})`, () => check({ machine })); };

test('a program starts at 0200 with everything at zero and the font below it', () => {
  const m = machineWith([0x1234]);
  assert.equal(m.pc, 0x200);
  assert.deepEqual([...m.memory.subarray(0x200, 0x203)], [0x12, 0x34, 0]);
  assert.deepEqual([...m.v], new Array(16).fill(0));
  assert.deepEqual([...m.memory.subarray(SMALL_AT, SMALL_AT + 5)], [0xf0, 0x90, 0x90, 0x90, 0xf0]);
  assert.equal(m.memory[LARGE_AT], 0x3c);
});

each('setting, adding and copying registers', ALL, (o) => {
  const m = ran([0x60ff, 0x7002, 0x8100, 0x6f07, 0x70ff], o);
  assert.equal(m.v[0], 0x00);
  assert.equal(m.v[1], 0x01);
  assert.equal(m.v[0xf], 0x07, 'adding a number leaves the flag alone');
});

each('jump, call and return', ALL, (o) => {
  const m = machineWith([0x1206, 0x0000, 0x0000, 0x220a, 0x6105, 0x00ee], o);
  const places = [];
  for (let i = 0; i < 4; i++) { m.step(); places.push(m.pc); }
  assert.deepEqual(places, [0x206, 0x20a, 0x208, 0x20a]);
  assert.equal(m.sp, 0);
});

each('the six skips', ALL, (o) => {
  const pc = (word) => ran([0x6005, 0x6105, 0x6206, word], o).pc;
  assert.equal(pc(0x3005), 0x20a); assert.equal(pc(0x3006), 0x208);
  assert.equal(pc(0x4005), 0x208); assert.equal(pc(0x4006), 0x20a);
  assert.equal(pc(0x5010), 0x20a); assert.equal(pc(0x5020), 0x208);
  assert.equal(pc(0x9010), 0x208); assert.equal(pc(0x9020), 0x20a);
});

/** Works out x and y through one instruction, and again with VF as either of them. */
function calculate(o, code, x, y) {
  const m = ran([0x6300 | x, 0x6400 | y, 0x8340 | code], o);
  return [m.v[3], m.v[0xf]];
}
each('arithmetic with the flag, for all bytes of interest', ALL, (o) => {
  const values = [0, 1, 2, 0x7f, 0x80, 0x81, 0xfe, 0xff];
  for (const x of values) for (const y of values) {
    assert.deepEqual(calculate(o, 4, x, y), [(x + y) & 255, x + y > 255 ? 1 : 0], `${x} + ${y}`);
    assert.deepEqual(calculate(o, 5, x, y), [(x - y) & 255, x >= y ? 1 : 0], `${x} - ${y}`);
    assert.deepEqual(calculate(o, 7, x, y), [(y - x) & 255, y >= x ? 1 : 0], `${y} - ${x}`);
    assert.equal(calculate(o, 1, x, y)[0], x | y);
    assert.equal(calculate(o, 2, x, y)[0], x & y);
    assert.equal(calculate(o, 3, x, y)[0], x ^ y);
  }
});
test('the shifts take Vy on the original and the XO-CHIP, and Vx on the SUPER-CHIP', () => {
  for (const [machine, from] of [['chip8', 0x81], ['xochip', 0x81], ['superchip', 0x42], ['hp48', 0x42]]) {
    assert.deepEqual(calculate({ machine }, 6, 0x42, 0x81), [from >> 1, from & 1], machine);
    assert.deepEqual(calculate({ machine }, 0xe, 0x42, 0x81), [(from << 1) & 255, from >> 7], machine);
  }
});
each('the flag is written last, and VF can be an operand', ALL, (o) => {
  assert.equal(ran([0x6fff, 0x6102, 0x8f14], o).v[0xf], 1, 'the carry wins over the sum');
  assert.equal(ran([0x6f03, 0x6102, 0x8f15], o).v[0xf], 1);
  assert.equal(ran([0x6f03, 0x6102, 0x8f17], o).v[0xf], 0);
  assert.equal(ran([0x6f02, 0x6105, 0x81f4], o).v[1], 7, 'VF is read before it is written');
  assert.equal(ran([0x6f02, 0x8ff6], o).v[0xf], 0);
  assert.equal(ran([0x6f80, 0x8ffe], o).v[0xf], 1);
});
test('only the original clears the flag after OR, AND and XOR', () => {
  for (const machine of ALL) for (const code of [1, 2, 3]) {
    assert.equal(ran([0x6f05, 0x6101, 0x8110 | code], { machine }).v[0xf], machine === 'chip8' ? 0 : 5, `${machine} 811${code}`);
  }
});

each('I is set, added to and pointed at digits', ALL, (o) => {
  assert.equal(ran([0xa123], o).i, 0x123);
  const m = ran([0xa123, 0x65ff, 0x6f09, 0xf51e], o);
  assert.equal(m.i, 0x222);
  assert.equal(m.v[0xf], 9, 'without touching the flag');
  assert.equal(ran([0x650b, 0xf529], o).i, SMALL_AT + 55);
  assert.equal(ran([0x65fb, 0xf529], o).i, SMALL_AT + 55, 'only the lower half counts');
});
test('the jump with an offset adds V0, or Vx on the SUPER-CHIP', () => {
  for (const [machine, pc] of [['chip8', 0x310], ['xochip', 0x310], ['superchip', 0x320], ['hp48', 0x320]]) {
    assert.equal(ran([0x6010, 0x6320, 0xb300], { machine }).pc, pc, machine);
  }
});
each('decimal digits', ALL, (o) => {
  for (const [value, digits] of [[0, [0, 0, 0]], [7, [0, 0, 7]], [128, [1, 2, 8]], [255, [2, 5, 5]]]) {
    const m = ran([0xa300, 0x6400 | value, 0xf433], o);
    assert.deepEqual([...m.memory.subarray(0x300, 0x303)], digits);
    assert.equal(m.i, 0x300);
  }
});
test('saving and loading registers moves I behind them, except on the SUPER-CHIP', () => {
  for (const machine of ALL) {
    const keeps = machine === 'superchip' || machine === 'hp48';
    const saved = ran([0x6011, 0x6122, 0x6233, 0x6344, 0xa300, 0xf255], { machine });
    assert.deepEqual([...saved.memory.subarray(0x300, 0x304)], [0x11, 0x22, 0x33, 0], machine);
    assert.equal(saved.i, keeps ? 0x300 : 0x303, machine);
    const loaded = ran([0xa206, 0xf265, 0x1204, 0x0102, 0x0304], { machine }, 2);
    assert.deepEqual([...loaded.v.subarray(0, 4)], [1, 2, 3, 0], machine);
    assert.equal(loaded.i, keeps ? 0x206 : 0x209, machine);
  }
});
test('random numbers keep to the mask, reach every value and follow the seed', () => {
  const draw = (seed) => { const m = machineWith([0xc00f, 0x1200], { seed }); return Array.from({ length: 400 }, () => { m.step(); m.step(); return m.v[0]; }); };
  const first = draw(5);
  assert.deepEqual(new Set(first), new Set(Array.from({ length: 16 }, (_, i) => i)));
  assert.deepEqual(draw(5), first);
  assert.notDeepEqual(draw(6), first);
});
test('programs can be as large as the memory allows', () => {
  assert.equal(machineWith(new Array(0x700).fill(0x1200)).memory[0xffe], 0x12);
  assert.throws(() => machineWith(new Array(0x701).fill(0x1200)), /3586 bytes, and there is room for 3584/);
  assert.equal(machineWith(new Array(0x7f00).fill(0x1200), { machine: 'xochip' }).memory[0xfffe], 0x12);
  assert.throws(() => machineWith([]), /empty/);
});

test('what stops a program: unknown instructions, the end of memory, too many calls, a return without a call', () => {
  const problem = (words, o, steps = 100) => ran(words, o, steps).problem;
  assert.match(problem([0x8008]), /8008 at 0200/);
  assert.match(problem([0x6000, 0x5001]), /5001 at 0202/);
  assert.match(problem([0x00ee]), /return/i);
  assert.match(problem([0x2200]), /call/i);
  assert.match(problem([0x1fff]), /end of the memory/);
  assert.match(problem([0x0000]), /0000 at 0200/);
  assert.match(problem([0x0123]), /machine code/);
  assert.equal(problem([0x1200]), '');
});
test('a stopped program stays where it is, frame after frame', () => {
  const m = ran([0x6001, 0x8008], {}, 5);
  assert.equal(m.pc, 0x202);
  assert.equal(m.v[0], 1);
  const { frame } = m;
  m.runFrame();
  assert.equal(m.frame, frame + 1);
});
test('the original allows 12 calls inside each other, the others 16', () => {
  const words = (depth) => [...Array.from({ length: depth }, (_, i) => 0x2202 + 2 * i), 0x1200 + depth * 2];
  assert.equal(ran(words(12), { machine: 'chip8' }, 30).problem, '');
  assert.notEqual(ran(words(13), { machine: 'chip8' }, 30).problem, '');
  assert.equal(ran(words(16), { machine: 'xochip' }, 30).problem, '');
  assert.notEqual(ran(words(17), { machine: 'xochip' }, 30).problem, '');
});
test('instructions of a later machine are unknown to the earlier ones', () => {
  const works = (word, machine) => ran([word], { machine }).problem === '';
  for (const word of [0x00c1, 0x00fb, 0x00fc, 0x00fe, 0x00ff, 0xf030, 0xf075, 0xf085]) assert.deepEqual(ALL.map((m) => works(word, m)), [false, true, true, true], word.toString(16));
  for (const word of [0x00d1, 0x5012, 0x5013, 0xf000, 0xf101, 0xf002, 0xf03a]) assert.deepEqual(ALL.map((m) => works(word, m)), [false, false, false, true], word.toString(16));
});
