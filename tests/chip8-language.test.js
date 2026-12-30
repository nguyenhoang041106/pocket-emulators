import assert from 'node:assert/strict';
import test from 'node:test';
import { assemble } from '../src/chip8/assembler.js';
import { decompile, describe } from '../src/chip8/disassembler.js';
import { Chip8 } from '../src/chip8/chip8.js';
import { walk } from '../src/chip8/walk.js';
import { guessMachine } from '../src/chip8/detect.js';

const hex = (bytes) => Buffer.from(bytes).toString('hex');
const made = (source) => { const result = assemble(source); assert.deepEqual(result.errors, [], source); return hex(result.bytes); };
const errors = (source) => assemble(source).errors.map(({ line, message }) => `${line}: ${message}`);

test('every instruction can be written', () => {
  const table = `CLS 00e0|RET 00ee|SCD 5 00c5|SCU 3 00d3|SCR 00fb|SCL 00fc|EXIT 00fd|LOW 00fe|HIGH 00ff|SYS 0x123 0123
    JP 0x345 1345|CALL 0x345 2345|SE V1, 7 3107|SNE V1, 7 4107|SE V1, V2 5120|SAVE V1 - V4 5142|LOAD V4 - V1 5413|LD V3, 0x2a 632a|ADD V3, 1 7301
    LD V1, V2 8120|OR V1, V2 8121|AND V1, V2 8122|XOR V1, V2 8123|ADD V1, V2 8124|SUB V1, V2 8125|SHR V1, V2 8126|SHR V1 8116|SUBN V1, V2 8127|SHL V1, V2 812e|SHL V1 811e
    SNE V1, V2 9120|LD I, 0x345 a345|JP V0, 0x345 b345|JP V3, 0x345 b345|RND VA, 15 ca0f|DRW V1, V2, 6 d126|SKP V1 e19e|SKNP V1 e1a1
    LD I, LONG 0x1234 f0001234|PLANE 3 f301|AUDIO f002|LD V1, DT f107|LD V1, K f10a|LD DT, V1 f115|LD ST, V1 f118|ADD I, V1 f11e|LD F, V1 f129|LD HF, V1 f130
    LD B, V1 f133|PITCH V1 f13a|LD [I], V1 f155|LD V1, [I] f165|LD R, V1 f175|LD V1, R f185`;
  for (const entry of table.split(/[|\n]/)) {
    const [, text, code] = /^\s*(.*) (\w+)$/.exec(entry);
    assert.equal(made(text), code, text);
    assert.equal(made(text.toLowerCase()), code, 'small letters do as well');
  }
});
test('every one of the 65,536 instructions comes back from its description', () => {
  for (const level of [0, 1, 2]) {
    const source = [], want = [];
    for (let word = 0; word < 65536; word++) {
      const { text, length } = describe(Uint8Array.from([word >> 8, word & 255, 0xab, 0xcd]), 0, level);
      source.push(text);
      want.push(word.toString(16).padStart(4, '0') + (length === 4 ? 'abcd' : ''));
    }
    // In pieces, since a program has room for 64 KB only.
    for (let at = 0; at < 65536; at += 8192) assert.equal(made(['machine xochip', ...source.slice(at, at + 8192)].join('\n')), want.slice(at, at + 8192).join(''));
  }
});
test('a description leaves alone what the machine does not know', () => {
  const says = (word, level) => describe(Uint8Array.from([word >> 8, word & 255, 0, 0]), 0, level).text;
  assert.equal(says(0x00ff, 0), 'DW 0x00FF');
  assert.equal(says(0x00ff, 1), 'HIGH');
  assert.equal(says(0xf301, 1), 'DW 0xF301');
  assert.equal(says(0x812a, 2), 'DW 0x812A');
  assert.equal(says(0xd01f, 0), 'DRW V0, V1, 15');
});

test('a description knows exactly the instructions that the machine carries out', () => {
  for (const [level, machine] of [[0, 'chip8'], [1, 'superchip'], [2, 'xochip']]) {
    for (let word = 0; word < 65536; word++) {
      if (word < 0x1000 && word > 0xff) continue; // machine code: it has a description, but nothing can carry it out
      if (word >> 12 === 15 && (word & 255) === 1 && word > 0xf3ff) continue; // there are only two planes, and the machine looks at no more
      const { known } = describe(Uint8Array.from([word >> 8, word & 255, 0, 0]), 0, level);
      const m = new Chip8(Uint8Array.from([0x22, 0x02, word >> 8, word & 255]), { machine, speed: 9 });
      m.step(); m.step(); // in a subroutine, so that it can also return
      assert.equal(m.problem === '', known, `${machine} ${word.toString(16)}`);
    }
  }
});
test('descriptions in full', () => {
  const says = (word) => describe(Uint8Array.from([word >> 8, word & 255, 0x12, 0x34]), 0, 2).text;
  const all = {
    '00E0': 'CLS', '00EE': 'RET', '0123': 'SYS 0x123', '00C4': 'SCD 4', '00D4': 'SCU 4', '00FB': 'SCR', '00FC': 'SCL', '00FD': 'EXIT', '00FE': 'LOW', '00FF': 'HIGH',
    1234: 'JP 0x234', 2234: 'CALL 0x234', '3A09': 'SE VA, 9', '4A0A': 'SNE VA, 0x0A', '5AB0': 'SE VA, VB', '5AB2': 'SAVE VA - VB', '5AB3': 'LOAD VA - VB', '6AFF': 'LD VA, 0xFF', '7A01': 'ADD VA, 1',
    '8AB0': 'LD VA, VB', '8AB1': 'OR VA, VB', '8AB2': 'AND VA, VB', '8AB3': 'XOR VA, VB', '8AB4': 'ADD VA, VB', '8AB5': 'SUB VA, VB', '8AB6': 'SHR VA, VB', '8AB7': 'SUBN VA, VB', '8ABE': 'SHL VA, VB', '9AB0': 'SNE VA, VB',
    A234: 'LD I, 0x234', B234: 'JP V0, 0x234', CA07: 'RND VA, 7', DAB5: 'DRW VA, VB, 5', EA9E: 'SKP VA', EAA1: 'SKNP VA', F000: 'LD I, LONG 0x1234', F201: 'PLANE 2', F002: 'AUDIO',
    FA07: 'LD VA, DT', FA0A: 'LD VA, K', FA15: 'LD DT, VA', FA18: 'LD ST, VA', FA1E: 'ADD I, VA', FA29: 'LD F, VA', FA30: 'LD HF, VA', FA33: 'LD B, VA', FA3A: 'PITCH VA', FA55: 'LD [I], VA', FA65: 'LD VA, [I]', FA75: 'LD R, VA', FA85: 'LD VA, R',
  };
  for (const [code, text] of Object.entries(all)) assert.equal(says(Number.parseInt(code, 16)), text, code);
});

test('names for places, numbers and registers', () => {
  assert.equal(made('speed = 3\nball = V4\nstart: ld ball, speed * 2 + 1\n jp start'), '64071200');
  assert.equal(made('jp end\ndb 1\nend: cls'), '12030100e0', 'also before they are given');
  assert.equal(made('one: jp .a\n.a: ret\ntwo: jp .a\n.a: ret'), '120200ee120600ee', 'names with a dot belong to the name before them');
  assert.equal(made('here_now: ld i, here_now + 2\nld v0, low(here_now)\nld v1, high(here_now)\ndw here'), 'a202600061020206');
});
test('numbers in all their forms, and what they are worth together', () => {
  assert.equal(made("db 10, 0x1f, $1f, #1f, 0b101, 'A', -1"), '0a1f1f1f0541ff');
  assert.equal(made('db 2+3*4, (2+3)*4, 7/2, 1<<4|3, 0xff&0x3c, 6^3, ~0&0xf, 10-3-2, -(2-5)'), '0e1403133c050f0503');
});
test('data: bytes, words, text, space and places', () => {
  assert.equal(made('db "Hi; \\"x\\"", 0'), '48693b202278' + '2200');
  assert.equal(made('dw 0x1234, 5\nds 3\nds 2, 7'), '123400050000000707');
  assert.equal(made('db 1\nalign 4\ndb 2\norg 0x208\ndb 3'), '0100000002000000' + '03');
});
test('pictures: rows of dots, and rows with four colours', () => {
  assert.equal(made('db %#..####.\ndb %#......##......#'), '9e8181');
  assert.equal(made('pic .123.123\npic 3.......\nx: pic 1.......'), '55' + '80' + '33' + '80' + '80' + '00');
});
test('the machine and the speed can be part of the program', () => {
  const { machine, speed, level } = assemble('machine superchip\nspeed 50\nhigh');
  assert.deepEqual([machine, speed, level], ['superchip', 50, 1]);
  assert.deepEqual([assemble('plane 1').level, assemble('plane 1').machine], [2, null]);
  assert.deepEqual(errors('machine chip8\nhigh'), ['2: HIGH needs the SUPER-CHIP or the XO-CHIP.']);
  assert.deepEqual(errors('machine superchip\nplane 1'), ['2: PLANE needs the XO-CHIP.']);
  assert.match(errors('machine amiga')[0], /^1: .*chip8, superchip, hp48 or xochip/);
});
test('where every line went, and which name stands where', () => {
  const { lines, names } = assemble('; hello\nmain: cls\n\nloop: jp loop\n.x: db 1,2,3');
  assert.deepEqual([...lines], [[0x200, 2], [0x202, 4], [0x204, 5]]);
  assert.deepEqual([...names], [[0x200, 'main'], [0x202, 'loop'], [0x204, 'loop.x']]);
});
test('mistakes are told by line, all at once', () => {
  assert.deepEqual(errors('cls\nfoo V1\njp nowhere\nld v1, 300'), [
    '2: foo is not an instruction.', '3: There is nothing called nowhere.', '4: 300 does not fit here. It has to be from -128 to 255.']);
  const first = (source) => errors(source)[0];
  assert.match(first('ld v1'), /1: LD cannot be written like this/);
  assert.match(first('drw v1, v2, 16'), /from 0 to 15/);
  assert.match(first('a: cls\na: cls'), /2: a is already used in line 1/);
  assert.match(first('v5 = 3'), /register/);
  assert.match(first('db (1+2'), /1: /);
  assert.match(first('db "abc'), /quotation mark/);
  assert.match(first('db %#.'), /8/);
  assert.match(first('org 0x100'), /back/);
  assert.match(first('ds later\nlater: cls'), /later has to be known/);
  assert.match(first('db 1/0'), /zero/);
  assert.match(first('org 0x1004\nx: cls\njp x'), /3: .*4095.*LONG/);
  assert.match(first('ds 70000'), /65536/);
  assert.match(first('machine chip8\nds 3585'), /2: .*room for 3584/);
  assert.match(first('db'), /needs/);
  assert.match(first('x = x'), /1: /);
  assert.match(first('jp v3, 0x500'), /V3|0x3/);
  assert.match(first(': cls'), /1: /);
  assert.match(first('cls cls'), /1: /);
  assert.equal(errors('cls ; fine\n\n   ; nothing\n').length, 0);
});
test('an empty program is empty', () => assert.deepEqual([...assemble('').bytes], []));

test('a finished program becomes a source text that makes the same program again', () => {
  const source = 'ld v0, 5\ncall draw\nloop: skp v0\njp loop\nse v1, 2\njp done\nld v2, 3\ndone: exit\ndraw: ld i, shape\ndrw v0, v0, 3\nret\nshape: db %####....\ndb 1, 2\ndb 0xff';
  const { bytes } = assemble(source);
  const text = decompile(bytes, 1);
  assert.equal(made(text), hex(bytes));
  assert.match(text, /EXIT/);
  assert.match(text, /CALL call_1/);
  assert.match(text, /LD I, data_1/);
  assert.match(text, /DB %####\.\.\.\./);
  assert.match(text, /call_1:\s+LD I/);
});
test('any bytes at all survive this', () => {
  let state = 9;
  const byte = () => (state = Math.imul(state, 1103515245) + 12345 >>> 0) >>> 16 & 255;
  for (let n = 0; n < 300; n++) {
    const bytes = Uint8Array.from({ length: 1 + byte() }, () => (byte() < 90 ? 0x12 : byte()));
    for (const level of [0, 1, 2]) assert.equal(made(decompile(bytes, level)), hex(bytes));
  }
});

test('the machine is guessed from the instructions the program can reach', () => {
  const guess = (source, name = 'game.ch8') => guessMachine(assemble(source).bytes, name);
  assert.equal(guess('cls\nloop: jp loop'), 'chip8');
  assert.equal(guess('high\nloop: jp loop'), 'superchip');
  assert.equal(guess('call sub\nx: jp x\nsub: se v1, 2\nret\nscr\nret'), 'superchip', 'behind calls and skips');
  assert.equal(guess('ld i, long far\nx: jp x\nfar: db 1'), 'xochip');
  assert.equal(guess('x: jp x\ndw 0x00ff, 0xf301'), 'chip8', 'not from pictures behind the program');
  assert.equal(guess('cls\nx: jp x', 'game.sc8'), 'superchip');
  assert.equal(guess('cls\nx: jp x', 'GAME.XO8'), 'xochip');
  assert.equal(guess('x: jp x\nds 4000'), 'xochip');
  assert.equal(guess('x: jp x\nds 3582'), 'chip8', 'as large as it can be');
  assert.equal(guess('x: jp x\nds 3583'), 'xochip');
  assert.equal(guess('high\nplane 2\nx: jp x'), 'xochip');
});
test('every single instruction leads to the first machine that has it', () => {
  const machines = ['chip8', 'superchip', 'xochip'];
  const guess = (...words) => guessMachine(Uint8Array.from(words.flatMap((word) => [word >> 8, word & 255])));
  for (let word = 0; word < 65536; word++) {
    if (word < 0x1000 && word > 0xff) continue;
    const large = word >> 12 === 13 && (word & 15) === 0; // a sprite without rows means something only on the later machines
    const level = large ? 1 : [0, 1, 2].findIndex((one) => describe(Uint8Array.from([word >> 8, word & 255, 0, 0]), 0, one).known);
    assert.equal(guess(word, 0x1202), machines[Math.max(0, level)], word.toString(16));
  }
});
test('the way through a program splits at every skip, and nowhere else', () => {
  const guess = (word) => guessMachine(Uint8Array.from([word >> 8, word & 255, 0x12, 0x02, 0x00, 0xff]));
  for (const word of [0x3000, 0x4000, 0x5000, 0x9000, 0xe09e, 0xe0a1]) assert.equal(guess(word), 'superchip', word.toString(16));
  for (const word of [0x6000, 0x7000, 0x8000, 0xa000, 0xc000, 0xd001, 0xf007]) assert.equal(guess(word), 'chip8', word.toString(16));
  // over a long instruction, which has a HIGH behind it
  assert.deepEqual([...walk(Uint8Array.from([0x30, 0, 0xf0, 0, 0x12, 0, 0x12, 0x06]), 2).reached.keys()].sort(), [0x200, 0x202, 0x206]);
});
test('the rarer sides of the language', () => {
  assert.equal(made('db 0x40 >> 2 + 1, 1 << 2 | 1, 7 - 2 - 1, 2 * 3 + 1, ~0 & 0x0f'), '0805040' + '70f');
  assert.equal(made('db 1\nalign 4\ndb 2\norg 0x206\ndb 3\nds 2, 9'), '0100000002000' + '3'.padStart(1) + '0909');
  assert.equal(made('db 1\norg 0x201\ndb 2'), '0102', 'ORG may name the place where the program is');
  assert.deepEqual(errors('.inner: cls'), ['1: .inner needs a name without a dot before it.']);
  assert.match(errors('ld v0, @3 cls')[0], /^1: @3 is not understood here/);
  assert.match(errors('plane 4\nmachine xochip')[0], /^1: 4 does not fit/);
  assert.match(errors('db 1\ndb 2\norg 0x201')[0], /^3: ORG cannot go back/);
});
