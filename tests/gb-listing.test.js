import assert from 'node:assert/strict';
import test from 'node:test';
import { listing } from '../src/gameboy/listing.js';

const bytes = [0x3e, 0x01, 0xea, 0x34, 0xc1, 0x06, 0x02, 0x04, 0xcd, 0x00, 0x20, 0xc9]; // ld a; ld [c134],a; ld b; inc b; call; ret
const read = (address) => bytes[address - 0x0100] ?? 0;
const places = (...args) => listing(read, ...args).map(({ at }) => at.toString(16));

test('instructions of different lengths before and after a place', () => {
  assert.deepEqual(places(0x0107, 3, 3), ['100', '102', '105', '107', '108', '10b']);
  assert.deepEqual(places(0x0100, 0, 2), ['100', '102']);
  assert.deepEqual(places(0x0100, 2, 1), ['fe', 'ff', '100']);
  const [row] = listing(read, 0x0102, 0, 1, new Map([[0x0102, 'keep'], [0xc134, 'score']]));
  assert.deepEqual(row, { at: 0x0102, name: 'keep', text: 'LD [score], A', known: true, length: 3, bytes: 'EA 34 C1' });
});
test('it begins and ends with the memory', () => {
  assert.deepEqual(places(0x0001, 4, 1), ['0', '1']);
  assert.deepEqual(places(0xfffe, 0, 5), ['fffe', 'ffff']);
  assert.deepEqual(places(0x0106, 2, 1).at(-1), '106', 'also a place inside an instruction can be shown');
  const [row] = listing((address) => address & 0xff, 0x00ea, 0, 1);
  assert.deepEqual([row.bytes, row.text], ['EA EB EC', 'LD [0xECEB], A']);
  const [last] = listing((address) => [0x01, 0x34, 0x12][(address - 0xffff) & 0xffff] ?? 0, 0xffff, 0, 1);
  assert.deepEqual([last.bytes, last.text], ['01 34 12', 'LD BC, 0x1234'], 'its bytes go on at the beginning');
});
