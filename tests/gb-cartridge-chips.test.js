import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCartridge, visibleBanks, send } from './helpers-cartridge.js';

const ON = [0x0000, 0x0a];
const WITH_RAM = { none: 0x08, MBC1: 0x03, MBC3: 0x13, MBC5: 0x1b };

/** Writes the number of each bank into its first byte and hands back what the banks hold afterwards. */
function markRam(cartridge, banks, select = (bank) => [0x4000, bank]) {
  for (let bank = 0; bank < banks; bank++) send(cartridge, select(bank), [0xa000, 0x40 + bank], [0xbfff, 0x80 + bank]);
  return Array.from({ length: banks }, (_, bank) => {
    send(cartridge, select(bank));
    return [cartridge.read(0xa000) - 0x40, cartridge.read(0xbfff) - 0x80];
  });
}

test('without a chip both banks are always there, and nothing written to the ROM matters', () => {
  const cartridge = makeCartridge();
  assert.deepEqual(visibleBanks(cartridge), [0, 1]);
  for (let address = 0; address < 0x8000; address += 0x80) cartridge.write(address, 0x02);
  assert.deepEqual(visibleBanks(cartridge), [0, 1]);
});

test('without a chip the RAM needs no switching on', () => {
  const cartridge = makeCartridge({ type: 0x08, ramCode: 2 });
  send(cartridge, [0xa000, 0x12], [0xbfff, 0x34], [0x0000, 0x00]);
  assert.deepEqual([cartridge.read(0xa000), cartridge.read(0xbfff)], [0x12, 0x34]);
});

test('a cartridge without RAM reads as ff there', () => {
  for (const type of Object.values(WITH_RAM)) {
    const cartridge = makeCartridge({ type });
    send(cartridge, ON, [0xa000, 0x12]);
    assert.equal(cartridge.read(0xa000), 0xff);
  }
});

test('RAM of 2 KB shows four times in its window', () => {
  for (const type of Object.values(WITH_RAM)) {
    const cartridge = makeCartridge({ type, ramCode: 1 });
    send(cartridge, ON, [0xa123, 0x12]);
    assert.deepEqual([0xa123, 0xa923, 0xb123, 0xb923].map((a) => cartridge.read(a)), [0x12, 0x12, 0x12, 0x12]);
  }
});

test('the chips hide the RAM until 0a is written, and every other value hides it again', () => {
  for (const type of [WITH_RAM.MBC1, WITH_RAM.MBC3, WITH_RAM.MBC5, 0x06]) {
    const cartridge = makeCartridge({ type, ramCode: 2 });
    assert.equal(cartridge.read(0xa000), 0xff);
    send(cartridge, [0xa000, 0x05]);
    send(cartridge, ON);
    assert.equal(cartridge.read(0xa000) & 0x0f, 0, 'a write while hidden is lost');
    send(cartridge, [0xa000, 0x05]);
    assert.equal(cartridge.read(0xa000) & 0x0f, 5);
    for (const value of [0x00, 0x01, 0x0b, 0xa0, 0xff]) {
      send(cartridge, ON, [0x0000, value], [0xa000, 0x07]);
      assert.equal(cartridge.read(0xa000), 0xff, `type ${type}, value ${value}`);
    }
    send(cartridge, ON);
    assert.equal(cartridge.read(0xa000) & 0x0f, 5, 'what was there is kept');
  }
});

test('MBC1, 2 and 3 look only at the lower half of the byte that switches the RAM on; MBC5 at all of it', () => {
  for (const [type, on] of [[0x03, true], [0x06, true], [0x13, true], [0x1b, false]]) {
    const cartridge = makeCartridge({ type, ramCode: 2 });
    send(cartridge, [0x0000, 0xfa], [0xa000, 0x03]);
    assert.equal(cartridge.read(0xa000) !== 0xff, on, `type ${type}`);
  }
});

test('the switch for the RAM reaches from 0000 to 1fff', () => {
  for (const type of [0x03, 0x13, 0x1b]) {
    const cartridge = makeCartridge({ type, ramCode: 2 });
    send(cartridge, [0x1fff, 0x0a]);
    assert.equal(cartridge.read(0xa000), 0);
    send(cartridge, [0x2000, 0x00]);
    assert.equal(cartridge.read(0xa000), 0);
  }
});

// MBC1

test('MBC1 starts with banks 0 and 1 and picks one of 31 with five bits', () => {
  const cartridge = makeCartridge({ type: 0x01, banks: 32 });
  assert.deepEqual(visibleBanks(cartridge), [0, 1]);
  for (let value = 0; value < 256; value++) {
    send(cartridge, [value % 2 ? 0x2000 : 0x3fff, value]);
    assert.deepEqual(visibleBanks(cartridge), [0, (value & 0x1f) || 1], `value ${value}`);
  }
});

test('MBC1 has two more bits for large games, and cannot show banks 20, 40 and 60 at 4000', () => {
  const cartridge = makeCartridge({ type: 0x01, banks: 128 });
  for (let high = 0; high < 4; high++) for (let low = 0; low < 32; low++) {
    send(cartridge, [high % 2 ? 0x4000 : 0x5fff, high | 0xfc], [0x2000, low]);
    assert.deepEqual(visibleBanks(cartridge), [0, (high << 5) | (low || 1)]);
  }
});

test('MBC1 in mode 1 moves the window at 0000 as well', () => {
  const cartridge = makeCartridge({ type: 0x01, banks: 128 });
  send(cartridge, [0x2000, 0x05], [0x4000, 0x02], [0x6000, 0x01]);
  assert.deepEqual(visibleBanks(cartridge), [0x40, 0x45]);
  send(cartridge, [0x7fff, 0xfe]);
  assert.deepEqual(visibleBanks(cartridge), [0, 0x45]);
  send(cartridge, [0x7fff, 0xff]);
  assert.deepEqual(visibleBanks(cartridge), [0x40, 0x45]);
});

test('MBC1 with a small ROM ignores the bits that have no bank, but still turns 0 into 1 first', () => {
  const cartridge = makeCartridge({ type: 0x01, banks: 16 });
  const shown = (value) => { send(cartridge, [0x2000, value]); return visibleBanks(cartridge)[1]; };
  assert.equal(shown(0x12), 2);
  assert.equal(shown(0x00), 1);
  assert.equal(shown(0x10), 0);
  send(cartridge, [0x4000, 3], [0x6000, 1]);
  assert.deepEqual(visibleBanks(cartridge), [0, 0]);
});

test('the parts of the bank number that a game has not set yet do not get in the way', () => {
  for (const type of [0x01, 0x06, 0x13, 0x1b]) {
    const cartridge = makeCartridge({ type, banks: 128, ramCode: 3 });
    send(cartridge, [0x2100, 0x05]);
    assert.deepEqual(visibleBanks(cartridge), [0, 5], cartridge.header.chip);
  }
});

test('MBC1 takes only two bits for the upper part of the number', () => {
  const cartridge = makeCartridge({ type: 0x01, banks: 128 });
  send(cartridge, [0x4000, 0xfd], [0x6000, 1]);
  assert.deepEqual(visibleBanks(cartridge), [0x20, 0x21]);
});

test('MBC1 has four banks of RAM, but only in mode 1', () => {
  const cartridge = makeCartridge({ type: 0x03, ramCode: 3 });
  send(cartridge, ON, [0x6000, 1]);
  assert.deepEqual(markRam(cartridge, 4), [[0, 0], [1, 1], [2, 2], [3, 3]]);
  send(cartridge, [0x6000, 0]);
  assert.equal(cartridge.read(0xa000), 0x40);
  send(cartridge, [0x6000, 1]);
  assert.equal(cartridge.read(0xa000), 0x43);
});

test('MBC1 with a single bank of RAM shows it for every number', () => {
  const cartridge = makeCartridge({ type: 0x03, ramCode: 2 });
  send(cartridge, ON, [0x6000, 1], [0xa000, 0x77], [0x4000, 3]);
  assert.equal(cartridge.read(0xa000), 0x77);
});

/** The place of the logo, filled with a made-up pattern; the real one is not needed. */
const pattern = Array.from({ length: 48 }, (_, i) => (i * 37 + 11) & 0xff);
const games = (...banks) => Object.fromEntries(banks.map((bank) => [bank * 0x4000 + 0x0104, pattern]));

test('a collection of games on an MBC1 is wired differently: 16 banks for each game', () => {
  const cartridge = makeCartridge({ type: 0x01, banks: 64, bytes: games(0x00, 0x10, 0x20, 0x30) });
  assert.deepEqual(visibleBanks(cartridge), [0, 1]);
  for (let game = 0; game < 4; game++) for (let bank = 0; bank < 32; bank++) {
    send(cartridge, [0x4000, game], [0x2000, bank], [0x6000, 1]);
    assert.deepEqual(visibleBanks(cartridge), [game << 4, (game << 4) | ((bank || 1) & 0x0f)]);
    send(cartridge, [0x6000, 0]);
    assert.equal(visibleBanks(cartridge)[0], 0);
  }
});

test('such a collection is known by the logos of its games', () => {
  const isCollection = (options) => {
    const cartridge = makeCartridge({ type: 0x01, banks: 64, ...options });
    send(cartridge, [0x4000, 1]);
    return visibleBanks(cartridge)[1] === 0x11;
  };
  assert.ok(isCollection({ bytes: games(0x00, 0x10, 0x20) }), 'three games');
  assert.ok(isCollection({ bytes: games(0x00, 0x20, 0x30) }));
  assert.ok(isCollection({ bytes: games(0x00, 0x10, 0x30) }));
  for (const bank of [0x10, 0x20, 0x30]) assert.ok(!isCollection({ bytes: games(0x00, bank) }), 'a single copy can be chance');
  for (const place of [0, 47]) {
    const other = { [0x10 * 0x4000 + 0x0104]: pattern.map((byte, i) => (i === place ? byte ^ 1 : byte)) };
    assert.ok(!isCollection({ bytes: { ...games(0x00, 0x10, 0x20), ...other } }), 'every byte of the logo counts');
  }
  assert.ok(!isCollection({ bytes: games(0x10, 0x20, 0x30) }), 'other logos than its own');
  assert.ok(!isCollection({}), 'empty places are no logos');
  assert.ok(!isCollection({ banks: 128, bytes: games(0x00, 0x10, 0x20, 0x30) }), 'all known ones have 1 MB');
  assert.ok(!isCollection({ banks: 32, bytes: games(0x00, 0x10) }));
});

// MBC2

test('MBC2 tells its two registers apart by bit 8 of the address', () => {
  const cartridge = makeCartridge({ type: 0x06, banks: 16 });
  assert.deepEqual(visibleBanks(cartridge), [0, 1]);
  for (const address of [0x0100, 0x01ff, 0x1100, 0x2100, 0x3fff]) for (let value = 0; value < 256; value += 7) {
    send(cartridge, [address, value]);
    assert.deepEqual(visibleBanks(cartridge), [0, (value & 0x0f) || 1]);
  }
  for (const address of [0x0000, 0x00ff, 0x2000, 0x3eff]) {
    send(cartridge, [address, 0x0a]);
    assert.equal(cartridge.read(0xa000), 0xf0);
    send(cartridge, [address, 0x00]);
    assert.equal(cartridge.read(0xa000), 0xff);
  }
  assert.deepEqual(visibleBanks(cartridge), [0, (252 & 0x0f) || 1]);
});

test('MBC2 has no registers from 4000 on', () => {
  const cartridge = makeCartridge({ type: 0x06, banks: 16 });
  send(cartridge, ON, [0x2100, 5]);
  for (const address of [0x4000, 0x4100, 0x5fff, 0x6000, 0x7fff]) send(cartridge, [address, 0x03]);
  assert.deepEqual(visibleBanks(cartridge), [0, 5]);
  assert.equal(cartridge.read(0xa000), 0xf0);
});

test('MBC2 keeps 512 half bytes, which show again and again up to bfff', () => {
  const cartridge = makeCartridge({ type: 0x06 });
  send(cartridge, ON, [0xa000, 0x5c], [0xa1ff, 0x73]);
  for (let start = 0xa000; start < 0xc000; start += 0x200) {
    assert.deepEqual([cartridge.read(start), cartridge.read(start + 0x1ff)], [0xfc, 0xf3]);
  }
  send(cartridge, [0xbe00, 0x01]);
  assert.equal(cartridge.read(0xa000), 0xf1);
  assert.equal(cartridge.ram[0], 0x01);
});

// MBC3

test('MBC3 picks one of 127 banks with seven bits', () => {
  const cartridge = makeCartridge({ type: 0x11, banks: 128 });
  assert.deepEqual(visibleBanks(cartridge), [0, 1]);
  for (let value = 0; value < 256; value++) {
    send(cartridge, [value % 2 ? 0x2000 : 0x3fff, value]);
    assert.deepEqual(visibleBanks(cartridge), [0, (value & 0x7f) || 1]);
  }
});

test('the larger MBC30 uses all eight bits', () => {
  const cartridge = makeCartridge({ type: 0x13, banks: 256, ramCode: 5 });
  send(cartridge, ON, [0x2000, 0x80]);
  assert.deepEqual(visibleBanks(cartridge), [0, 0x80]);
  send(cartridge, [0x2000, 0x00]);
  assert.deepEqual(visibleBanks(cartridge), [0, 1]);
  send(cartridge, [0x2000, 0xff]);
  assert.deepEqual(visibleBanks(cartridge), [0, 0xff]);
  assert.deepEqual(markRam(cartridge, 8).map(([bank]) => bank), [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('MBC3 has four banks of RAM', () => {
  const cartridge = makeCartridge({ type: 0x13, ramCode: 3 });
  send(cartridge, ON);
  assert.deepEqual(markRam(cartridge, 4), [[0, 0], [1, 1], [2, 2], [3, 3]]);
  send(cartridge, [0x5fff, 1]);
  assert.equal(cartridge.read(0xa000), 0x41);
});

test('MBC3 without a clock has nothing at 08 to 0c', () => {
  const cartridge = makeCartridge({ type: 0x13, ramCode: 3 });
  send(cartridge, ON, [0x4000, 0x00], [0xa000, 0x11], [0x4000, 0x08], [0xa000, 0x22]);
  assert.equal(cartridge.read(0xa000), 0xff);
  send(cartridge, [0x4000, 0x00]);
  assert.equal(cartridge.read(0xa000), 0x11);
  assert.equal(cartridge.clock, null);
});

// MBC5

test('MBC5 picks any of 512 banks, bank 0 as well', () => {
  const cartridge = makeCartridge({ type: 0x19, banks: 512 });
  assert.deepEqual(visibleBanks(cartridge), [0, 1]);
  for (let bank = 0; bank < 512; bank++) {
    send(cartridge, [bank % 2 ? 0x2000 : 0x2fff, bank & 0xff], [bank % 2 ? 0x3000 : 0x3fff, (bank >> 8) | 0xfe]);
    assert.deepEqual(visibleBanks(cartridge), [0, bank]);
  }
});

test('MBC5 keeps the two parts of the bank number apart', () => {
  const cartridge = makeCartridge({ type: 0x19, banks: 512 });
  send(cartridge, [0x3000, 1]);
  assert.deepEqual(visibleBanks(cartridge), [0, 0x101]);
  send(cartridge, [0x2000, 0x34]);
  assert.deepEqual(visibleBanks(cartridge), [0, 0x134]);
  send(cartridge, [0x3000, 0]);
  assert.deepEqual(visibleBanks(cartridge), [0, 0x34]);
});

test('MBC5 has sixteen banks of RAM', () => {
  const cartridge = makeCartridge({ type: 0x1b, ramCode: 4 });
  send(cartridge, ON);
  assert.deepEqual(markRam(cartridge, 16, (bank) => [0x4000, bank | 0xf0]).map(([bank]) => bank), [...Array(16).keys()]);
  send(cartridge, [0x5fff, 2]);
  assert.equal(cartridge.read(0xa000), 0x42);
});

test('MBC5 with a motor uses bit 3 for the motor and not for the RAM', () => {
  const cartridge = makeCartridge({ type: 0x1e, ramCode: 3 });
  send(cartridge, ON, [0x4000, 1], [0xa000, 0x99], [0x4000, 0x09]);
  assert.equal(cartridge.read(0xa000), 0x99);
  const large = makeCartridge({ type: 0x1e, ramCode: 4 });
  send(large, ON, [0x4000, 1], [0xa000, 0x99], [0x4000, 0x09]);
  assert.equal(large.read(0xa000), 0x99);
  for (const [bank, value] of [[3, 0x0b], [7, 0xff]]) {
    send(large, [0x4000, value], [0xa000, 0x50 + bank]);
    assert.equal(large.ram[bank * 0x2000], 0x50 + bank);
  }
});

test('the registers from 6000 on do nothing on MBC5', () => {
  const cartridge = makeCartridge({ type: 0x1b, banks: 4, ramCode: 3 });
  send(cartridge, ON, [0x2000, 2], [0x4000, 1], [0xa000, 0x55], [0x6000, 0], [0x7fff, 3]);
  assert.deepEqual([...visibleBanks(cartridge), cartridge.read(0xa000)], [0, 2, 0x55]);
});
