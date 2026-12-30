import test from 'node:test';
import assert from 'node:assert/strict';
import { run, hex } from './helpers-cpu.js';

// Machine cycles of every instruction, sixteen to a line. Conditional jumps are
// counted here without the jump; "." marks CB and the bytes that are no instruction.
const CYCLES = `
  1 3 2 2 1 1 2 1  5 2 2 2 1 1 2 1
  2 3 2 2 1 1 2 1  3 2 2 2 1 1 2 1
  2 3 2 2 1 1 2 1  2 2 2 2 1 1 2 1
  2 3 2 2 3 3 3 1  2 2 2 2 1 1 2 1
  1 1 1 1 1 1 2 1  1 1 1 1 1 1 2 1
  1 1 1 1 1 1 2 1  1 1 1 1 1 1 2 1
  1 1 1 1 1 1 2 1  1 1 1 1 1 1 2 1
  2 2 2 2 2 2 1 2  1 1 1 1 1 1 2 1
  1 1 1 1 1 1 2 1  1 1 1 1 1 1 2 1
  1 1 1 1 1 1 2 1  1 1 1 1 1 1 2 1
  1 1 1 1 1 1 2 1  1 1 1 1 1 1 2 1
  1 1 1 1 1 1 2 1  1 1 1 1 1 1 2 1
  2 3 3 4 3 4 2 4  2 4 3 . 3 6 2 4
  2 3 3 . 3 4 2 4  2 4 3 . 3 . 2 4
  3 3 2 . . 4 2 4  4 1 4 . . . 2 4
  3 3 2 1 . 4 2 4  3 2 4 1 . . 2 4
`.trim().split(/\s+/);

// The flags under which the condition of a jump does not hold.
const refused = (code) => ({ 0x00: 0x80, 0x08: 0x00, 0x10: 0x10, 0x18: 0x00 })[code & 0x18];

test('every instruction takes its published number of cycles', () => {
  assert.equal(CYCLES.length, 256);
  CYCLES.forEach((cycles, code) => {
    if (cycles === '.') return;
    assert.equal(run([code, 0, 0], { f: refused(code) }).took, Number(cycles), hex(code));
  });
});

test('after CB a register takes 2 cycles, memory 4, and 3 when BIT only looks at it', () => {
  for (let code = 0; code < 256; code++) {
    const memory = (code & 7) === 6, looks = (code & 0xc0) === 0x40;
    assert.equal(run([0xcb, code]).took, memory ? (looks ? 3 : 4) : 2, `cb ${hex(code)}`);
  }
});

// Which cycle does what. The rest of the machine moves on in every one of them,
// so the order counts, not only the sum. "-" is a cycle without memory.
const ORDER = [
  ['LD B,(HL)', [0x46], 'r0100 rc000'],
  ['LD (HL),n', [0x36, 0x12], 'r0100 r0101 wc000=12'],
  ['LD A,(nn)', [0xfa, 0x34, 0xc1], 'r0100 r0101 r0102 rc134'],
  ['LD (nn),A', [0xea, 0x34, 0xc1], 'r0100 r0101 r0102 wc134=aa'],
  ['LDH A,(n)', [0xf0, 0x44], 'r0100 r0101 rff44'],
  ['LDH (n),A', [0xe0, 0x44], 'r0100 r0101 wff44=aa'],
  ['LD (nn),SP', [0x08, 0x34, 0xc1], 'r0100 r0101 r0102 wc134=00 wc135=d0'],
  ['LD SP,HL', [0xf9], 'r0100 -'],
  ['LD HL,SP+e', [0xf8, 0x01], 'r0100 r0101 -'],
  ['ADD SP,e', [0xe8, 0x01], 'r0100 r0101 - -'],
  ['ADD A,(HL)', [0x86], 'r0100 rc000'],
  ['ADD HL,BC', [0x09], 'r0100 -'],
  ['INC BC', [0x03], 'r0100 -'],
  ['DEC BC', [0x0b], 'r0100 -'],
  ['INC (HL)', [0x34], 'r0100 rc000 wc000=01'],
  ['DEC (HL)', [0x35], 'r0100 rc000 wc000=ff'],
  ['SET 0,(HL)', [0xcb, 0xc6], 'r0100 r0101 rc000 wc000=01'],
  ['SRL (HL)', [0xcb, 0x3e], 'r0100 r0101 rc000 wc000=00'],
  ['BIT 0,(HL)', [0xcb, 0x46], 'r0100 r0101 rc000'],
  ['PUSH BC', [0xc5], 'r0100 - wcfff=bb wcffe=cc'],
  ['POP BC', [0xc1], 'r0100 rd000 rd001'],
  ['JP nn', [0xc3, 0x34, 0x12], 'r0100 r0101 r0102 -'],
  ['JP HL', [0xe9], 'r0100'],
  ['JR e', [0x18, 0x10], 'r0100 r0101 -'],
  ['CALL nn', [0xcd, 0x34, 0x12], 'r0100 r0101 r0102 - wcfff=01 wcffe=03'],
  ['RST 38', [0xff], 'r0100 - wcfff=01 wcffe=01'],
  ['RET', [0xc9], 'r0100 rd000 rd001 -'],
  ['RETI', [0xd9], 'r0100 rd000 rd001 -'],
  ['RET NC, taken', [0xd0], 'r0100 - rd000 rd001 -'],
  ['RET C, not taken', [0xd8], 'r0100 -'],
];

for (const [name, program, want] of ORDER) {
  test(`${name} uses its cycles in the right order`, () => {
    const { bus } = run(program, { a: 0xaa, bc: 0xbbcc, hl: 0xc000, sp: 0xd000 });
    assert.equal(bus.trace.join(' '), want);
  });
}
