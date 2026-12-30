import test from 'node:test';
import assert from 'node:assert/strict';
import { machine, run } from './helpers-cpu.js';

const NOP = 0x00, HALT = 0x76, STOP = 0x10, DI = 0xf3, EI = 0xfb, RETI = 0xd9;
/** Whether interrupts are allowed after each of the steps. */
const allowed = (program, steps, before = false) => {
  const { cpu } = machine(program);
  cpu.ime = before;
  return Array.from({ length: steps }, () => { cpu.step(); return cpu.ime; });
};

test('interrupts are not allowed at the start', () => {
  assert.equal(machine([]).cpu.ime, false);
});

test('EI allows interrupts one instruction later', () => {
  assert.deepEqual(allowed([EI, NOP, NOP], 3), [false, true, true]);
});

test('EI after EI does not wait any longer', () => {
  assert.deepEqual(allowed([EI, EI, NOP], 3), [false, true, true]);
});

test('DI forbids interrupts at once, also straight after EI', () => {
  assert.deepEqual(allowed([DI, NOP], 2, true), [false, false]);
  assert.deepEqual(allowed([EI, DI, NOP], 3), [false, false, false]);
});

test('EI while they are allowed keeps them allowed', () => {
  assert.deepEqual(allowed([EI, NOP], 2, true), [true, true]);
});

test('RETI returns and allows interrupts at once', () => {
  const { cpu, r } = run([RETI], { sp: 0xc000 }, { 0xc000: [0x34, 0x12] });
  assert.deepEqual([r.pc, r.sp, cpu.ime], [0x1234, 0xc002, true]);
});

test('HALT makes the processor wait while time goes on', () => {
  const { cpu, r, took, bus } = run([HALT, 0x3c], {}, {}, 5);
  assert.deepEqual([cpu.halted, r.pc, r.a, took], [true, 0x0101, 0, 5]);
  assert.deepEqual(bus.trace, ['r0100', 'r0101', 'r0101', 'r0101', 'r0101']);
});

test('after HALT the processor goes on with the next instruction once it is woken', () => {
  const { cpu, r } = run([HALT, 0x3c], {}, {}, 3);
  cpu.halted = false;
  cpu.step();
  assert.deepEqual([r.a, r.pc], [1, 0x0102]);
});

test('STOP skips the byte after it and stops the processor', () => {
  const { cpu, r } = run([STOP, 0x3c, 0x3c], {}, {}, 3);
  assert.deepEqual([cpu.stopped, r.pc, r.a], [true, 0x0102, 0]);
});

test('the eleven bytes that are no instruction lock the processor up for good', () => {
  for (const code of [0xd3, 0xdb, 0xdd, 0xe3, 0xe4, 0xeb, 0xec, 0xed, 0xf4, 0xfc, 0xfd]) {
    const { cpu, r, took } = run([code, 0x3c], {}, {}, 4);
    assert.deepEqual([cpu.locked, r.pc, r.a, took], [true, 0x0101, 0, 4], code.toString(16));
  }
});

test('nothing else locks it up', () => {
  for (let code = 0; code < 256; code++) {
    if ([0xd3, 0xdb, 0xdd, 0xe3, 0xe4, 0xeb, 0xec, 0xed, 0xf4, 0xfc, 0xfd].includes(code)) continue;
    assert.equal(run([code]).cpu.locked, false, code.toString(16));
  }
});
