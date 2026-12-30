import assert from 'node:assert/strict';
import test from 'node:test';
import { MomentError, pack, unpack } from '../src/shared/moment.js';
import { crc32 } from '../src/shared/crc32.js';
import { ALL, machineWith } from './helpers.js';

const machine = (kind = 'xochip') => { const m = machineWith([0xc0ff, 0xd015, 0x7101, 0x1200], { machine: kind, speed: 7 }); for (let i = 0; i < 9; i++) m.runFrame(); m.step(); return m; };

test('a moment comes back from its bytes as it was', () => {
  for (const kind of ALL) {
    const m = machine(kind), moment = m.save();
    assert.deepEqual(unpack(pack('chip8', 'abc', moment), 'chip8', 'abc', m.save()), moment);
  }
});
test('a moment of another machine or program is refused', () => {
  const m = machine(), bytes = pack('chip8', 'abc', m.save());
  assert.throws(() => unpack(bytes, 'chip8', 'abd', m.save()), (e) => e instanceof MomentError && /another program/.test(e.message));
  assert.throws(() => unpack(bytes, 'gameboy', 'abc', m.save()), /another program/);
  assert.throws(() => unpack(bytes, 'chip8', 'abc', machine('chip8').save()), /another version|other settings/);
});
test('a damaged file is refused, wherever the damage is', () => {
  const m = machine('chip8'), bytes = pack('chip8', 'abc', m.save());
  for (let at = 0; at < bytes.length; at += at < 700 ? 1 : 97) {
    const bad = bytes.slice(); bad[at] ^= 1;
    assert.throws(() => unpack(bad, 'chip8', 'abc', m.save()), MomentError, `byte ${at}`);
  }
  for (const length of [0, 5, 12, 300, bytes.length - 1]) assert.throws(() => unpack(bytes.slice(0, length), 'chip8', 'abc', m.save()), MomentError);
});
test('the checksum is the usual CRC-32, so a program keeps its number', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array()), 0);
});
