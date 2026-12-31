import assert from 'node:assert/strict';
import test from 'node:test';
import { assemble } from '../src/gameboy/assembler.js';
import { describe } from '../src/gameboy/disassembler.js';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { PORTS } from '../src/gameboy/language.js';
import { loadCartridge } from '../src/gameboy/cartridge/load.js';
import { makeRom } from './helpers-cartridge.js';

const UNUSED = [0xd3, 0xdb, 0xdd, 0xe3, 0xe4, 0xeb, 0xec, 0xed, 0xf4, 0xfc, 0xfd];
const all = Array.from({ length: 256 }, (_, code) => code);
const describing = (bytes, at = 0x0150, names) => describe((address) => bytes[address - at] ?? 0, at, names);
/** The bytes of a text, which has to be without mistakes. */
function bytesOf(text, count, at = 0x0150) {
  const { rom, errors } = assemble(`org ${at}\n${text}`);
  assert.deepEqual(errors, [], text);
  return [...rom.subarray(at, at + count)];
}
const mistakes = (text) => assemble(text).errors.map(({ line, message }) => `${line}: ${message}`).join('\n');

test('instructions, from the tables that everybody uses', () => {
  const known = {
    'NOP': [0x00], 'LD BC, 0x1234': [0x01, 0x34, 0x12], 'LD [BC], A': [0x02], 'INC BC': [0x03], 'INC B': [0x04], 'DEC B': [0x05], 'LD B, 0x12': [0x06, 0x12],
    'RLCA': [0x07], 'LD [0xC123], SP': [0x08, 0x23, 0xc1], 'ADD HL, BC': [0x09], 'LD A, [BC]': [0x0a], 'RRCA': [0x0f], 'STOP': [0x10, 0x00], 'RLA': [0x17],
    'JR 0x0150': [0x18, 0xfe], 'JR NZ, 0x0157': [0x20, 0x05], 'LD [HL+], A': [0x22], 'DAA': [0x27], 'LD A, [HL+]': [0x2a], 'CPL': [0x2f], 'LD SP, 0xFFFE': [0x31, 0xfe, 0xff],
    'LD [HL-], A': [0x32], 'LD [HL], 0x05': [0x36, 0x05], 'SCF': [0x37], 'JR C, 0x014E': [0x38, 0xfc], 'LD A, [HL-]': [0x3a], 'CCF': [0x3f], 'LD B, C': [0x41], 'LD H, [HL]': [0x66],
    'HALT': [0x76], 'LD [HL], A': [0x77], 'LD A, L': [0x7d], 'ADD A, B': [0x80], 'ADC A, C': [0x89], 'SUB D': [0x92], 'SBC A, E': [0x9b], 'AND H': [0xa4], 'XOR A': [0xaf], 'OR [HL]': [0xb6], 'CP B': [0xb8],
    'RET NZ': [0xc0], 'POP BC': [0xc1], 'JP NZ, 0x1234': [0xc2, 0x34, 0x12], 'JP 0x1234': [0xc3, 0x34, 0x12], 'CALL NZ, 0x1234': [0xc4, 0x34, 0x12], 'PUSH BC': [0xc5], 'ADD A, 0x01': [0xc6, 0x01], 'RST 0x08': [0xcf],
    'RET': [0xc9], 'CALL 0x1234': [0xcd, 0x34, 0x12], 'RETI': [0xd9], 'CP 0x90': [0xfe, 0x90], 'LDH [LCDC], A': [0xe0, 0x40], 'LDH [0xFF80], A': [0xe0, 0x80], 'LDH [C], A': [0xe2], 'ADD SP, -2': [0xe8, 0xfe],
    'JP HL': [0xe9], 'LD [0xC000], A': [0xea, 0x00, 0xc0], 'LDH A, [JOYP]': [0xf0, 0x00], 'POP AF': [0xf1], 'DI': [0xf3], 'PUSH AF': [0xf5], 'LD HL, SP + 5': [0xf8, 0x05], 'LD HL, SP - 5': [0xf8, 0xfb], 'LD SP, HL': [0xf9], 'EI': [0xfb], 'RST 0x38': [0xff],
    'RLC B': [0xcb, 0x00], 'RRC C': [0xcb, 0x09], 'RL D': [0xcb, 0x12], 'RR E': [0xcb, 0x1b], 'SLA H': [0xcb, 0x24], 'SRA L': [0xcb, 0x2d], 'SWAP A': [0xcb, 0x37], 'SRL [HL]': [0xcb, 0x3e],
    'BIT 7, H': [0xcb, 0x7c], 'RES 0, A': [0xcb, 0x87], 'SET 3, [HL]': [0xcb, 0xde],
  };
  for (const [text, bytes] of Object.entries(known)) {
    assert.deepEqual(bytesOf(text, bytes.length), bytes, text);
    assert.deepEqual(describing(bytes), { text, length: bytes.length, known: true });
  }
});
test('every instruction can be read as text and written again', () => {
  for (const code of all) {
    for (const [low, high] of [[0x00, 0x00], [0x7f, 0xc0], [0x80, 0xff], [0xff, 0x12]]) {
      if (code === 0x10 && low) continue; // the byte after STOP means nothing
      const bytes = [code, low, high], { text, length, known } = describing(bytes);
      assert.equal(known, !UNUSED.includes(code));
      assert.deepEqual(bytesOf(text, length), bytes.slice(0, length), text);
    }
    const { text, length } = describing([0xcb, code]);
    assert.equal(length, 2);
    assert.deepEqual(bytesOf(text, 2), [0xcb, code], text);
  }
  assert.deepEqual(describing([0xd3]), { text: 'DB 0xD3', length: 1, known: false });
});
test('they are as long as the processor finds them', () => {
  const jumps = new Set([0x18, 0xc3, 0xcd, 0xc9, 0xd9, 0xe9, 0x76, ...UNUSED, ...all.filter((code) => (code & 0xc7) === 0xc7)]);
  for (const code of all) {
    if (jumps.has(code)) continue;
    // Each condition is tried with all flags on and all flags off, and one of the two does not jump.
    const ends = [0x00, 0xf0].map((flags) => {
      const { cpu, step } = (() => { const gameboy = new GameBoy(loadCartridge(makeRom({ bytes: { 0x0100: [code, 0x40, 0xc1] } }))); return { cpu: gameboy.cpu, step: () => gameboy.step() }; })();
      Object.assign(cpu.r, { pc: 0x0100, sp: 0xdff0, hl: 0xc100, bc: 0xc200, de: 0xc300 });
      cpu.r.f = flags;
      step();
      return cpu.r.pc;
    });
    assert.ok(ends.includes(0x0100 + describing([code, 0x40, 0xc1]).length), code.toString(16));
  }
});
test('places are called by their names', () => {
  const names = new Map([[0x1234, 'draw'], [0xc000, 'score'], [0x0157, 'draw.next']]);
  const named = (...bytes) => describing(bytes, 0x0150, names).text;
  assert.equal(named(0xcd, 0x34, 0x12), 'CALL draw');
  assert.equal(named(0xfa, 0x00, 0xc0), 'LD A, [score]');
  assert.equal(named(0x20, 0x05), 'JR NZ, draw.next');
  assert.equal(named(0xf0, 0x44), 'LDH A, [LY]');
  assert.equal(named(0x21, 0x40, 0xff), 'LD HL, LCDC');
  assert.equal(named(0xc6, 0x00), 'ADD A, 0x00');
  assert.equal(describing([0x18, 0x00], 0xfffe).text, 'JR 0x0000', 'the addresses go around');
});

test('a program with names, numbers, data and room in the memory', () => {
  const { rom, errors, names } = assemble(`
; a little program
SPEED = 2 * 3
      org 0xc000
score: ds 2
lives: ds 1
      org 0x0150
start: ld a, SPEED + 1 ; seven
.again: dec a
      jr nz, .again
      ld hl, score + 1
      ld [lives], a
      ld b, high(score)
      ld c, low(lives)
      jp start
other:
.again: jr .again
letters: db "AB", 'C', -1, 0b101
      dw start, 0x1234
tile: pic .1230123 ; a tile, here called pic ....1111
      ds 3, 0xee
end:`);
  assert.deepEqual(errors, []);
  assert.equal(rom.length, 0x8000);
  assert.deepEqual([...rom.subarray(0x0150, [...names].find(([, name]) => name === 'end')[0])], [
    0x3e, 7, 0x3d, 0x20, 0xfd, 0x21, 0x01, 0xc0, 0xea, 0x02, 0xc0, 0x06, 0xc0, 0x0e, 0x02, 0xc3, 0x50, 0x01, 0x18, 0xfe,
    65, 66, 67, 255, 5, 0x50, 0x01, 0x34, 0x12, 0b01010101, 0b00110011, 0xee, 0xee, 0xee,
  ]);
  assert.equal(names.get(0xc002), 'lives');
  assert.equal(names.get(0x0152), 'start.again');
  assert.ok(![...names.values()].includes('SPEED'), 'a number is no place');
});
test('the registers of the hardware have their usual names', () => {
  const groups = { FF00: 'JOYP SB SC', FF04: 'DIV TIMA TMA TAC', FF0F: 'IF', FF10: 'NR10 NR11 NR12 NR13 NR14', FF16: 'NR21 NR22 NR23 NR24 NR30 NR31 NR32 NR33 NR34', FF20: 'NR41 NR42 NR43 NR44 NR50 NR51 NR52',
    FF40: 'LCDC STAT SCY SCX LY LYC DMA BGP OBP0 OBP1 WY WX', FF4D: 'KEY1', FF4F: 'VBK', FF51: 'HDMA1 HDMA2 HDMA3 HDMA4 HDMA5', FF68: 'BCPS BCPD OCPS OCPD', FF70: 'SVBK', FFFF: 'IE' };
  const known = Object.entries(groups).flatMap(([first, names]) => names.split(' ').map((name, at) => [name, parseInt(first, 16) + at]));
  assert.deepEqual([...PORTS], known);
});
test('sums, and what goes on at the limits', () => {
  assert.deepEqual(bytesOf('db (1 | 4) + 0x10, 3 * (2 + 1), ~0 & 15, 6 ^ 3, 1 << 5, 0x80 >> 3', 6), [0x15, 9, 15, 5, 32, 16]);
  assert.deepEqual(bytesOf('dw -32768, 65535\nds 2\nld hl, -1', 9), [0x00, 0x80, 0xff, 0xff, 0, 0, 0x21, 0xff, 0xff]);
  assert.deepEqual(bytesOf('ldh a, [c]\nldh [c], a', 2), [0xf2, 0xe2]);
  assert.deepEqual(bytesOf('SIZE = 2\nds SIZE, 7\nnop', 3), [7, 7, 0]);
  assert.deepEqual([...assemble('org 0x7ffe\nld a, 1').rom.subarray(0x7ffe)], [0x3e, 1], 'up to the last byte');
  assert.match(mistakes('dw 65536'), /does not fit/);
  assert.match(mistakes('dw -32769'), /does not fit/);
  assert.match(mistakes('ld hl, -32769'), /does not fit/);
  assert.match(mistakes('ds LATER\nLATER = 5'), /1: .*LATER/);
  assert.match(mistakes('db "open'), /quotation mark is missing/);
  assert.match(mistakes("db 'x"), /quotation mark is missing/);
  assert.match(mistakes('pic 00000004'), /row of dots|understood/);
});
test('mistakes are told with their lines, all at once', () => {
  assert.equal(mistakes('ld a, 256\n nonsense a\n ld [bc], b\n jp nowhere'), [
    '1: 256 does not fit here. It has to be from -128 to 255.', '2: nonsense is not an instruction.', '3: LD cannot be written like this.', '4: There is nothing called nowhere.'].join('\n'));
  assert.match(mistakes('org 0x200\nfar: nop\norg 0x300\njr far'), /^4: This is too far away for JR\. JP reaches it\.$/);
  assert.match(mistakes('ldh [0xc000], a'), /from 65280 to 65535/);
  assert.match(mistakes('org 0xc000\nnop'), /^2: .*only DS/);
  assert.match(mistakes('org 0x7fff\nld a, 1'), /2: .*32 KB/);
  assert.match(mistakes('x: nop\nx: nop'), /2: x is already used in line 1/);
  assert.match(mistakes('a = 5'), /a is a register/i);
  assert.match(mistakes('LCDC = 5'), /LCDC is already/);
  assert.match(mistakes('bit 8, a'), /1: 8 does not fit here/);
  assert.match(mistakes('rst 9'), /1: 9 does not fit here/);
  assert.match(mistakes('org 0x100\nds 4\norg 0x102\nnop'), /4: .*something else already/i);
  assert.match(mistakes('pic 123'), /8/);
  assert.match(mistakes('pic'), /row of dots/);
  assert.match(mistakes('pic ..12ab..'), /understood|row of dots/);
  assert.match(mistakes('ld a, [hl'), /missing/);
  assert.match(mistakes('x = y\ny = x'), /explained by itself/);
});
