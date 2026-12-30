import assert from 'node:assert/strict';
import test from 'node:test';
import { fileName, kindOf } from '../src/app/files.js';
import { cleanSettings, settingsFor } from '../src/app/settings.js';
import { MACHINES } from '../src/chip8/machines.js';
import { about, pack } from '../src/shared/moment.js';
import { fitScreen } from '../src/app/picture.js';
import { Chip8 } from '../src/chip8/chip8.js';

const bytes = (...list) => Uint8Array.from(list);
const text = (words) => new TextEncoder().encode(words);

test('files are told apart by what is in them and by their ending', () => {
  const rom = bytes(0x00, 0xe0, 0x12, 0x02);
  for (const name of ['a.ch8', 'A.CH8', 'a.c8', 'a.sc8', 'a.xo8', 'a.rom', 'a.bin', 'a']) assert.equal(kindOf(name, rom), 'program', name);
  for (const name of ['a.asm', 'a.txt', 'a.s', 'a.c8s']) assert.equal(kindOf(name, text('cls\n')), 'source', name);
  assert.equal(kindOf('a.bin', pack('chip8', 'x', new Chip8(rom).save())), 'moment');
  for (const name of ['a.gb', 'A.GBC', 'a.sgb', 'a.cgb']) assert.equal(kindOf(name, rom), 'game', name);
  for (const name of ['a.sav', 'a.SRM']) assert.equal(kindOf(name, rom), 'save', name);
});
test('files that cannot be used say why', () => {
  assert.throws(() => kindOf('a.zip', bytes(0x50, 0x4b, 3, 4)), /unpack/i);
  assert.throws(() => kindOf('a.ch8', bytes(0x50, 0x4b, 3, 4)), /unpack/i);
  assert.throws(() => kindOf('a.gb', new Uint8Array(20_000_000)), /too large/);
  assert.throws(() => kindOf('a.8o', text(': main')), /Octo/);
  assert.throws(() => kindOf('a.ch8', bytes()), /empty/);
  assert.throws(() => kindOf('a.ch8', new Uint8Array(0x10000)), /too large/);
  assert.throws(() => kindOf('a.txt', new Uint8Array(2_000_000)), /too large/);
});
test('file names are safe everywhere', () => {
  assert.equal(fileName('Worm: part 1/2?', '.ch8'), 'Worm- part 1-2-.ch8');
  assert.equal(fileName('..', '.asm'), 'program.asm');
});

test('settings start from the guess, and what was chosen before wins', () => {
  const rom = bytes(0x00, 0xff, 0x12, 0x02); // switches to the large picture
  assert.deepEqual(settingsFor(rom, 'a.ch8'), { machine: 'superchip', quirks: MACHINES.superchip.quirks, speed: 30 });
  const mine = { machine: 'hp48', quirks: { ...MACHINES.hp48.quirks, wraps: true }, speed: 7 };
  assert.deepEqual(settingsFor(rom, 'a.ch8', mine), mine);
});
test('settings from a file or from the browser are checked', () => {
  const good = { machine: 'xochip', quirks: { ...MACHINES.xochip.quirks, waits: 'always' }, speed: 5000 };
  assert.deepEqual(cleanSettings(good), good);
  assert.equal(cleanSettings(null), null);
  assert.equal(cleanSettings({ machine: 'toString', speed: 3 }), null);
  assert.deepEqual(cleanSettings({ machine: 'chip8', speed: 1e9, quirks: { waits: 'maybe', wraps: 'yes', other: 1, keepsIndex: true } }),
    { machine: 'chip8', speed: 20000, quirks: { ...MACHINES.chip8.quirks, keepsIndex: true } });
  assert.equal(cleanSettings({ machine: 'chip8', speed: 0 }).speed, 1);
  assert.equal(cleanSettings({ machine: 'chip8', speed: 'fast' }).speed, 12);
});
test('a saved moment can tell what it belongs to and carry a note', () => {
  const machine = new Chip8(bytes(0x12, 0x00)), packed = pack('chip8', 'abcd', machine.save(), { name: 'Loop' });
  assert.deepEqual(about(packed), { machine: 'chip8', program: 'abcd', note: { name: 'Loop' } });
  assert.equal(about(pack('chip8', 'abcd', machine.save())).note, null);
  packed[40] ^= 1;
  assert.throws(() => about(packed), /damaged/);
  assert.throws(() => about(bytes(1, 2)), /not a saved moment/);
});
test('every dot of the picture is equally large when there is room', () => {
  assert.deepEqual(fitScreen(1000, 1000, 1), { width: 896, height: 448 });
  assert.deepEqual(fitScreen(1000, 200, 1), { width: 384, height: 192 });
  assert.deepEqual(fitScreen(1000, 1000, 1.5), { width: 128 * 11 / 1.5, height: 64 * 11 / 1.5 });
  assert.deepEqual(fitScreen(64, 64, 1), { width: 64, height: 32 });
});
