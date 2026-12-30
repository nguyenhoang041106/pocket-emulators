import test from 'node:test';
import assert from 'node:assert/strict';
import { machine, hex } from './helpers-cpu.js';

const NOP = 0x00, HALT = 0x76, STOP = 0x10, DI = 0xf3, EI = 0xfb, RETI = 0xd9, INC_A = 0x3c, INC_B = 0x04;
const IF = 0xff0f, IE = 0xffff;

/** A processor that allows interrupts, with the given ones waiting and wanted. */
function interrupted(program, waiting, wanted = 0x1f, registers = {}) {
  const m = machine(program, { sp: 0xd000, ...registers }, { [IF]: 0xe0 | waiting, [IE]: wanted });
  m.cpu.ime = true;
  return m;
}
const steps = (cpu, count) => { let took = 0; for (let i = 0; i < count; i++) took += cpu.step(); return took; };

// Taking an interrupt

test('an interrupt calls its own address in five cycles', () => {
  for (const [bit, address] of [[0x01, 0x40], [0x02, 0x48], [0x04, 0x50], [0x08, 0x58], [0x10, 0x60]]) {
    const { cpu, r, bus, memory } = interrupted([INC_A], bit, 0x1f, { pc: 0x1234 });
    assert.equal(cpu.step(), 5);
    assert.deepEqual([r.pc, r.sp, r.a], [address, 0xcffe, 0]);
    assert.deepEqual(bus.trace, ['r1234', '-', '-', 'wcfff=12', 'wcffe=34']);
    assert.equal(memory[IF], 0xe0, 'the request is answered');
    assert.equal(cpu.ime, false, 'and no other can come in between');
  }
});

test('an interrupt that comes while the next instruction is fetched is still taken before it', () => {
  const { cpu, r, bus, memory } = interrupted([INC_A], 0x00, 0x1f, { pc: 0x1234 });
  const read = bus.read;
  bus.read = (address) => { memory[IF] |= 0x04; return read.call(bus, address); };
  assert.equal(cpu.step(), 5);
  assert.deepEqual([r.pc, r.a, memory[0xcffe], memory[0xcfff]], [0x50, 0, 0x34, 0x12]);
});

test('HALT ends in the cycle in which an interrupt comes, and that cycle is the fetch', () => {
  const comesLater = (ime) => {
    const m = interrupted([HALT, INC_A], 0x00), { bus, memory } = m, read = bus.read;
    m.cpu.ime = ime;
    let count = 0;
    bus.read = (address) => { if (++count === 4) memory[IF] |= 0x04; return read.call(bus, address); };
    return { ...m, took: steps(m.cpu, 4) };
  };
  const taken = comesLater(true), passed = comesLater(false);
  assert.deepEqual([taken.took, taken.r.pc, taken.r.a, taken.memory[0xcffe]], [3 + 5, 0x50, 0, 0x01]);
  assert.deepEqual([passed.took, passed.r.pc, passed.r.a], [3 + 1, 0x0102, 1]);
});

test('the first of several interrupts is taken, and the others go on waiting', () => {
  for (const [waiting, wanted, address, left] of [[0x1f, 0x1f, 0x40, 0x1e], [0x1e, 0x1f, 0x48, 0x1c], [0x1f, 0x18, 0x58, 0x17], [0x14, 0x1f, 0x50, 0x10]]) {
    const { cpu, r, memory } = interrupted([], waiting, wanted);
    cpu.step();
    assert.deepEqual([r.pc, memory[IF] & 0x1f], [address, left]);
  }
});

test('no interrupt is taken that is not wanted, not requested or not allowed', () => {
  for (const [waiting, wanted, ime] of [[0x04, 0x1b, true], [0x00, 0x1f, true], [0x1f, 0x1f, false], [0x00, 0xff, true]]) {
    const { cpu, r } = interrupted([INC_A], waiting, wanted);
    cpu.ime = ime;
    assert.equal(cpu.step(), 1);
    assert.deepEqual([r.pc, r.a], [0x0101, 1]);
  }
});

test('the upper three bits of the two registers mean nothing', () => {
  const { cpu, r, memory } = interrupted([INC_A], 0xe0, 0xe0);
  cpu.step();
  assert.deepEqual([r.pc, memory[IF]], [0x0101, 0xe0]);
});

test('RETI goes back to where the program was, and the next interrupt follows at once', () => {
  const { cpu, r, memory } = interrupted([INC_A, INC_A], 0x05);
  memory[0x40] = RETI;
  steps(cpu, 2);
  assert.deepEqual([r.pc, r.sp, cpu.ime], [0x0100, 0xd000, true]);
  cpu.step();
  assert.deepEqual([r.pc, r.a], [0x50, 0]);
});

test('after EI one more instruction runs before an interrupt', () => {
  const { cpu, r, memory } = interrupted([EI, INC_A, INC_A], 0x01);
  cpu.ime = false;
  steps(cpu, 3);
  assert.deepEqual([r.pc, r.a], [0x40, 1]);
  assert.equal(memory[0xcffe], 0x02);
});

test('DI straight after EI lets no interrupt in', () => {
  const { cpu, r } = interrupted([EI, DI, INC_A, INC_A], 0x01);
  cpu.ime = false;
  steps(cpu, 4);
  assert.deepEqual([r.pc, r.a], [0x0104, 2]);
});

test('EI just before an interrupt does not allow another one inside it', () => {
  const { cpu, r, bus, memory } = interrupted([EI, NOP], 0x00);
  cpu.step(); // they are allowed already, so the interrupt can follow EI at once
  memory[IF] = 0x01;
  cpu.step();
  assert.equal(r.pc, 0x40);
  memory[IF] = 0x02;
  cpu.step();
  assert.deepEqual([r.pc, cpu.ime], [0x41, false]);
});

test('storing the address decides late which interrupt is taken', () => {
  // The first byte stored falls on the register that says which interrupts are wanted.
  const into = (pc, waiting) => {
    const m = interrupted([], waiting, 0x1f, { sp: 0x0000, pc });
    m.cpu.step();
    return [hex(m.r.pc, 4), hex(m.memory[IF] & 0x1f), m.cpu.ime];
  };
  assert.deepEqual(into(0x0200, 0x03), ['0048', '01', false], 'now only the second one is wanted');
  assert.deepEqual(into(0x2000, 0x03), ['0000', '03', false], 'now none is, and the program goes on at 0');
  // The second byte comes too late to change anything.
  const m = interrupted([], 0x01, 0x1f, { sp: 0x0001, pc: 0x1200 });
  m.cpu.step();
  assert.deepEqual([m.r.pc, m.memory[IE]], [0x40, 0x00]);
});

test('a processor that is locked up takes no interrupt', () => {
  const { cpu, r } = interrupted([0xd3], 0x00);
  cpu.step();
  cpu.bus.memory[IF] = 0x01;
  assert.equal(steps(cpu, 3), 3);
  assert.equal(r.pc, 0x0101);
});

// HALT

test('an interrupt ends HALT and comes back to the instruction after it', () => {
  const { cpu, r, memory } = interrupted([HALT, INC_A], 0x00);
  steps(cpu, 4);
  assert.deepEqual([cpu.halted, r.pc], [true, 0x0101]);
  memory[IF] = 0x04;
  assert.equal(cpu.step(), 5);
  assert.deepEqual([cpu.halted, r.pc, memory[0xcffe]], [false, 0x50, 0x01]);
});

test('an interrupt that is not wanted does not end HALT', () => {
  const { cpu, memory } = interrupted([HALT, INC_A], 0x00, 0x01);
  cpu.step();
  memory[IF] = 0x1e;
  steps(cpu, 3);
  assert.equal(cpu.halted, true);
});

test('while interrupts are not allowed, one ends HALT but is not taken', () => {
  const { cpu, r, memory } = interrupted([HALT, INC_A, INC_A], 0x00);
  cpu.ime = false;
  steps(cpu, 3);
  memory[IF] = 0x04;
  assert.equal(cpu.step(), 1, 'the next instruction runs at once');
  assert.deepEqual([cpu.halted, r.pc, r.a, memory[IF]], [false, 0x0102, 1, 0x04]);
});

test('HALT while an interrupt waits but is not allowed makes the next byte count twice', () => {
  const run = (program, count) => { const m = interrupted(program, 0x01); m.cpu.ime = false; steps(m.cpu, count); return m; };
  const simple = run([HALT, INC_A, INC_B, INC_B], 4);
  assert.deepEqual([simple.cpu.halted, simple.r.a, simple.r.b, simple.r.pc], [false, 2, 1, 0x0103]);
  const long = run([HALT, 0x3e, 0x14, INC_B], 3); // ld a,3e and then inc d
  assert.deepEqual([hex(long.r.a), long.r.d, long.r.pc], ['3e', 1, 0x0103]);
  const call = run([HALT, 0xc7], 2); // RST 00 comes back to itself
  assert.deepEqual([call.r.pc, call.memory[0xcffe]], [0x0000, 0x01]);
  assert.deepEqual([run([HALT, HALT, INC_A], 5).r.pc, run([HALT, HALT, INC_A], 5).r.a], [0x0101, 0], 'a second HALT never ends');
});

test('EI and then HALT while an interrupt waits: it comes back to HALT', () => {
  const { cpu, r, memory } = interrupted([EI, HALT, INC_A], 0x01);
  memory[0x40] = RETI;
  cpu.ime = false;
  steps(cpu, 3);
  assert.deepEqual([r.pc, memory[0xcffe]], [0x40, 0x01]);
  steps(cpu, 4);
  assert.deepEqual([cpu.halted, r.pc, r.a], [true, 0x0102, 0]);
  const elsewhere = interrupted([], 0x01, 0x1f, { pc: 0x0210 });
  elsewhere.memory.set([EI, HALT], 0x0210);
  elsewhere.cpu.ime = false;
  steps(elsewhere.cpu, 3);
  assert.equal(elsewhere.memory[0xcffe], 0x11);
});

// STOP

test('STOP makes everything stand still until a button is pressed', () => {
  const { cpu, r, bus } = interrupted([STOP, 0x00, INC_A], 0x00);
  cpu.step();
  bus.trace.length = 0;
  assert.equal(steps(cpu, 3), 3);
  assert.deepEqual([cpu.stopped, r.pc], [true, 0x0102]);
  assert.deepEqual(bus.trace, ['z', 'z', 'z']);
  bus.memory[IF] = 0x01;
  cpu.step();
  assert.equal(cpu.stopped, true, 'an interrupt alone does not end it');
  bus.memory[IF] = 0x00;
  bus.button = true;
  cpu.step();
  assert.deepEqual([cpu.stopped, r.pc, r.a], [false, 0x0103, 1]);
});

test('what STOP does depends on the buttons and on a waiting interrupt', () => {
  const stop = (button, waiting) => {
    const m = interrupted([STOP, INC_A, INC_A], waiting);
    m.cpu.ime = false;
    m.bus.button = button;
    m.cpu.step();
    return [m.cpu.stopped, m.cpu.halted, m.r.pc, m.bus.trace.includes('div')];
  };
  assert.deepEqual(stop(false, 0x00), [true, false, 0x0102, true]);
  assert.deepEqual(stop(false, 0x01), [true, false, 0x0101, true]);
  assert.deepEqual(stop(true, 0x00), [false, true, 0x0102, false], 'it is a HALT of two bytes');
  assert.deepEqual(stop(true, 0x01), [false, false, 0x0101, false], 'it does nothing');
});
