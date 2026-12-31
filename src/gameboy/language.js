// The language of the Game Boy's processor: how each of its instructions is written.

const R = ['B', 'C', 'D', 'E', 'H', 'L', '[HL]', 'A'];
const PAIRS = ['BC', 'DE', 'HL', 'SP'], CONDITIONS = ['NZ', 'Z', 'NC', 'C'];

/**
 * What the operands stand for that are not words of the language:
 * n8, n16   a number in the next one or two bytes
 * near      a place, as the distance from the next instruction
 * [n16]     what is at a place
 * [port]    what is at a place from FF00 on, with one byte
 * step      a number that is added, from -128 to 127
 * SP+step   the same, added to SP
 * a number  only this one
 */
export const LENGTHS = { n8: 1, n16: 2, near: 1, '[n16]': 2, '[port]': 1, step: 1, 'SP+step': 1 };

/** The instructions by their first byte, each as its name and its operands. Eleven bytes stand for none. */
export const PLAIN = new Array(256).fill(null);
/** And by the byte after CB. */
export const EXTENDED = Array.from({ length: 256 }, (_, code) => {
  const target = R[code & 7], bit = code >> 3 & 7;
  return code < 0x40 ? [['RLC', 'RRC', 'RL', 'RR', 'SLA', 'SRA', 'SWAP', 'SRL'][bit], target] : [[, 'BIT', 'RES', 'SET'][code >> 6], bit, target];
});

const put = (code, ...form) => { PLAIN[code] = form; };
for (const [code, name] of Object.entries({
  0x00: 'NOP', 0x07: 'RLCA', 0x0f: 'RRCA', 0x10: 'STOP', 0x17: 'RLA', 0x1f: 'RRA', 0x27: 'DAA', 0x2f: 'CPL', 0x37: 'SCF', 0x3f: 'CCF',
  0xc9: 'RET', 0xd9: 'RETI', 0xf3: 'DI', 0xfb: 'EI',
})) put(code, name);
put(0x08, 'LD', '[n16]', 'SP');
put(0x18, 'JR', 'near');
PAIRS.forEach((pair, at) => {
  const row = at << 4, place = ['[BC]', '[DE]', '[HL+]', '[HL-]'][at], kept = ['BC', 'DE', 'HL', 'AF'][at];
  put(row | 0x01, 'LD', pair, 'n16');
  put(row | 0x02, 'LD', place, 'A');
  put(row | 0x03, 'INC', pair);
  put(row | 0x09, 'ADD', 'HL', pair);
  put(row | 0x0a, 'LD', 'A', place);
  put(row | 0x0b, 'DEC', pair);
  put(row | 0xc1, 'POP', kept);
  put(row | 0xc5, 'PUSH', kept);
});
CONDITIONS.forEach((condition, at) => {
  const row = at << 3;
  put(row | 0x20, 'JR', condition, 'near');
  put(row | 0xc0, 'RET', condition);
  put(row | 0xc2, 'JP', condition, 'n16');
  put(row | 0xc4, 'CALL', condition, 'n16');
});
R.forEach((target, at) => {
  const row = at << 3;
  put(row | 0x04, 'INC', target);
  put(row | 0x05, 'DEC', target);
  put(row | 0x06, 'LD', target, 'n8');
  R.forEach((from, other) => { put(0x40 | row | other, 'LD', target, from); });
  const form = [['ADD', 'A'], ['ADC', 'A'], ['SUB'], ['SBC', 'A'], ['AND'], ['XOR'], ['OR'], ['CP']][at];
  R.forEach((from, other) => { put(0x80 | row | other, ...form, from); });
  put(row | 0xc6, ...form, 'n8');
  put(row | 0xc7, 'RST', row);
});
put(0x76, 'HALT');
put(0xc3, 'JP', 'n16');
put(0xcd, 'CALL', 'n16');
put(0xe0, 'LDH', '[port]', 'A');
put(0xe2, 'LDH', '[C]', 'A');
put(0xe8, 'ADD', 'SP', 'step');
put(0xe9, 'JP', 'HL');
put(0xea, 'LD', '[n16]', 'A');
put(0xf0, 'LDH', 'A', '[port]');
put(0xf2, 'LDH', 'A', '[C]');
put(0xf8, 'LD', 'HL', 'SP+step');
put(0xf9, 'LD', 'SP', 'HL');
put(0xfa, 'LD', 'A', '[n16]');

/** The registers of the machine around the processor, by the names that everybody uses. */
export const PORTS = new Map(Object.entries({
  JOYP: 0x00, SB: 0x01, SC: 0x02, DIV: 0x04, TIMA: 0x05, TMA: 0x06, TAC: 0x07, IF: 0x0f,
  NR10: 0x10, NR11: 0x11, NR12: 0x12, NR13: 0x13, NR14: 0x14, NR21: 0x16, NR22: 0x17, NR23: 0x18, NR24: 0x19,
  NR30: 0x1a, NR31: 0x1b, NR32: 0x1c, NR33: 0x1d, NR34: 0x1e, NR41: 0x20, NR42: 0x21, NR43: 0x22, NR44: 0x23, NR50: 0x24, NR51: 0x25, NR52: 0x26,
  LCDC: 0x40, STAT: 0x41, SCY: 0x42, SCX: 0x43, LY: 0x44, LYC: 0x45, DMA: 0x46, BGP: 0x47, OBP0: 0x48, OBP1: 0x49, WY: 0x4a, WX: 0x4b,
  KEY1: 0x4d, VBK: 0x4f, HDMA1: 0x51, HDMA2: 0x52, HDMA3: 0x53, HDMA4: 0x54, HDMA5: 0x55, BCPS: 0x68, BCPD: 0x69, OCPS: 0x6a, OCPD: 0x6b, SVBK: 0x70, IE: 0xff,
}).map(([name, at]) => [name, 0xff00 | at]));
