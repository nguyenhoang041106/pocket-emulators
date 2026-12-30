import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCartridge, CartridgeError } from '../src/gameboy/cartridge/load.js';
import { readHeader } from '../src/gameboy/cartridge/header.js';
import { makeRom, makeCartridge } from './helpers-cartridge.js';

test('the header says what is in the cartridge', () => {
  const header = readHeader(makeRom({ type: 0x10, banks: 128, ramCode: 3, title: 'MY OWN GAME' }));
  assert.deepEqual(header, {
    title: 'MY OWN GAME', type: 0x10, chip: 'MBC3', battery: true, clock: true, rumble: false,
    romSize: 2 * 1024 * 1024, ramSize: 32 * 1024, colorOnly: false, checksumRight: true,
  });
});

test('every type of cartridge that can be played is known', () => {
  const [battery, clock, rumble] = ['battery', 'clock', 'rumble'];
  const expected = {
    0x00: ['none'], 0x08: ['none'], 0x09: ['none', battery],
    0x01: ['MBC1'], 0x02: ['MBC1'], 0x03: ['MBC1', battery],
    0x05: ['MBC2'], 0x06: ['MBC2', battery],
    0x0f: ['MBC3', battery, clock], 0x10: ['MBC3', battery, clock], 0x11: ['MBC3'], 0x12: ['MBC3'], 0x13: ['MBC3', battery],
    0x19: ['MBC5'], 0x1a: ['MBC5'], 0x1b: ['MBC5', battery], 0x1c: ['MBC5', rumble], 0x1d: ['MBC5', rumble], 0x1e: ['MBC5', battery, rumble],
  };
  for (const [type, parts] of Object.entries(expected)) {
    const { header } = makeCartridge({ type: Number(type) });
    assert.deepEqual([header.chip, ...[battery, clock, rumble].filter((part) => header[part])], parts, `type ${type}`);
  }
});

test('the header gives the sizes of ROM and RAM', () => {
  for (let code = 0; code <= 8; code++) assert.equal(readHeader(makeRom({ romCode: code })).romSize, (32 * 1024) << code);
  for (const code of [9, 0x52, 0xff]) assert.equal(readHeader(makeRom({ romCode: code })).romSize, null, `code ${code}`);
  [0, 2, 8, 32, 128, 64].forEach((kb, code) => assert.equal(readHeader(makeRom({ ramCode: code })).ramSize, kb * 1024));
  assert.equal(readHeader(makeRom({ ramCode: 6 })).ramSize, 0);
});

test('an MBC2 has its RAM inside, whatever the header says', () => {
  assert.equal(readHeader(makeRom({ type: 0x06, ramCode: 0 })).ramSize, 512);
  assert.equal(readHeader(makeRom({ type: 0x05, ramCode: 3 })).ramSize, 512);
});

test('the title ends at the first zero, or before the colour mark, and holds no odd characters', () => {
  assert.equal(readHeader(makeRom({ title: 'SIXTEEN LETTERS!' })).title, 'SIXTEEN LETTERS!');
  assert.equal(readHeader(makeRom({ title: 'FIFTEEN LETTERS', bytes: { 0x0143: [0x80, 0x41] } })).title, 'FIFTEEN LETTERS');
  assert.equal(readHeader(makeRom({ title: 'SIXTEEN LETTERSS', bytes: { 0x0144: 0x41 } })).title, 'SIXTEEN LETTERSS');
  assert.equal(readHeader(makeRom({ title: '\0B' })).title, '');
  assert.equal(readHeader(makeRom({ title: 'A\0B' })).title, 'A');
  assert.equal(readHeader(makeRom({ bytes: { 0x0134: [0x41, 0x01, 0x7f, 0xe4, 0x42, 0x20, 0] } })).title, 'AB');
});

test('a healthy file gives no warning', () => {
  assert.deepEqual(makeCartridge().warnings, []);
  assert.deepEqual(makeCartridge({ type: 0x19, banks: 512, ramCode: 4 }).warnings, []);
  assert.deepEqual(makeCartridge({ bytes: { 0x0143: 0x80 } }).warnings, []);
});

test('what looks wrong but may still run gives a warning', () => {
  const checksum = makeCartridge({ bytes: { 0x014d: 0x00 } });
  assert.equal(checksum.header.checksumRight, false);
  assert.match(checksum.warnings.join(), /checksum/);
  assert.match(makeCartridge({ bytes: { 0x0143: 0xc0 } }).warnings.join(), /Game Boy Color/);
  assert.match(makeCartridge({ type: 0x01, banks: 4, romCode: 2 }).warnings.join(), /64 KB.*128 KB/);
});

test('what is missing from an incomplete file reads as ff', () => {
  const cartridge = makeCartridge({ type: 0x01, banks: 4, romCode: 2 });
  cartridge.write(0x2000, 3);
  assert.equal(cartridge.read(0x4000), 3);
  cartridge.write(0x2000, 5);
  assert.equal(cartridge.read(0x4000), 0xff);
});

test('a file that is longer than its header says is used in full', () => {
  const cartridge = makeCartridge({ type: 0x01, banks: 6, romCode: 0 });
  assert.deepEqual(cartridge.warnings, []);
  cartridge.write(0x2000, 5);
  assert.equal(cartridge.read(0x4000), 5);
  cartridge.write(0x2000, 7);
  assert.equal(cartridge.read(0x4000), 0xff);
});

test('files that cannot be played are refused, with the reason', () => {
  const refuses = (bytes, reason) => assert.throws(() => loadCartridge(bytes), (error) => {
    assert.ok(error instanceof CartridgeError, String(error));
    assert.match(error.message, reason);
    return true;
  });
  refuses(new Uint8Array(0), /too small/);
  refuses(makeRom().slice(0, 0x014f), /too small/);
  refuses(new Uint8Array(8 * 1024 * 1024 + 1), /too large/);
  for (const length of [0x8000, 9 * 1024 * 1024]) refuses(Uint8Array.from({ length }, (_, i) => [0x50, 0x4b, 0x03, 0x04][i] ?? 0), /ZIP/);
  const chips = { 0x0b: 'MMM01', 0x0c: 'MMM01', 0x0d: 'MMM01', 0x20: 'MBC6', 0x22: 'MBC7', 0xfc: 'Pocket Camera', 0xfd: 'TAMA5', 0xfe: 'HuC3', 0xff: 'HuC1' };
  for (const [type, chip] of Object.entries(chips)) refuses(makeRom({ type: Number(type) }), new RegExp(chip));
  refuses(makeRom({ type: 0x04 }), /unknown.*\(04\)/);
  refuses(makeRom({ type: 0xb7 }), /unknown.*\(b7\)/);
});

test('only all four bytes together are the mark of a ZIP archive', () => {
  const mark = [0x50, 0x4b, 0x03, 0x04];
  for (let missing = 0; missing < 4; missing++) {
    const bytes = mark.map((byte, i) => (i === missing ? 0 : byte));
    assert.equal(makeCartridge({ bytes: { 0x0000: bytes } }).header.title, 'TEST');
  }
});

test('the smallest file that has a whole header is taken', () => {
  const cartridge = loadCartridge(makeRom().slice(0, 0x0150));
  assert.equal(cartridge.header.title, 'TEST');
  assert.equal(cartridge.read(0x0150), 0xff);
  assert.equal(cartridge.read(0x7fff), 0xff);
});

test('the file itself is never changed', () => {
  const file = makeRom({ type: 0x03, banks: 4, ramCode: 3 });
  const before = file.slice();
  const cartridge = loadCartridge(file);
  for (let address = 0; address < 0x8000; address += 0x100) cartridge.write(address, 0x0a);
  cartridge.write(0xa000, 0x55);
  assert.deepEqual(file, before);
});
