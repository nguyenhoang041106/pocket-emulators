import test from 'node:test';
import assert from 'node:assert/strict';
import { saveBattery, loadBattery, BatteryError } from '../src/gameboy/cartridge/battery.js';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { saveState, loadState } from '../src/gameboy/state.js';
import { makeCartridge, send } from './helpers-cartridge.js';

// What a game saves lies in the RAM of its cartridge, which a battery keeps. In a
// file it has the form that other emulators use too, so .sav files can be exchanged.

const NOW = 1_800_000_000; // seconds since 1970
const DAY = 86400;
const plain = (options) => makeCartridge({ type: 0x03, ramCode: 2, ...options }); // MBC1, 8 KB
const clocked = () => makeCartridge({ type: 0x10, ramCode: 3 }); // MBC3, 32 KB and a clock
const setClock = (cartridge, values) => { Object.assign(cartridge.clock, values); return cartridge; };
const timeOf = ({ clock }) => [clock.days, clock.hours, clock.minutes, clock.seconds];
const numbers = (bytes, start) => Array.from({ length: 10 }, (_, i) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(start + i * 4, true));

test('the file is the RAM of the cartridge, byte by byte', () => {
  const cartridge = plain();
  send(cartridge, [0x0000, 0x0a], [0xa000, 0x12], [0xbfff, 0x34]);
  const file = saveBattery(cartridge, NOW);
  assert.deepEqual([file.length, file[0], file[1], file[0x1fff]], [0x2000, 0x12, 0x00, 0x34]);
  send(cartridge, [0xa000, 0x99]);
  assert.equal(file[0], 0x12, 'it is a copy');
});

test('a game finds what it saved the last time', () => {
  const first = plain();
  send(first, [0x0000, 0x0a], [0xa123, 0x56]);
  const second = plain(), { ram } = second;
  loadBattery(second, saveBattery(first, NOW), NOW);
  assert.equal(second.ram, ram, 'in the same place');
  assert.equal(second.read(0xa123), 0xff, 'the RAM is still switched off');
  send(second, [0x0000, 0x0a]);
  assert.equal(second.read(0xa123), 0x56);
});

test('the half bytes of an MBC2 and the largest RAM are kept as well', () => {
  for (const [options, size, address] of [[{ type: 0x06, ramCode: 0 }, 512, 0xa1ff], [{ type: 0x1b, ramCode: 4 }, 128 * 1024, 0xbfff]]) {
    const first = plain(options), second = plain(options);
    send(first, [0x0000, 0x0a], [address, 0x07]);
    const file = saveBattery(first, NOW);
    assert.equal(file.length, size);
    loadBattery(second, file, NOW);
    send(second, [0x0000, 0x0a]);
    assert.equal(second.read(address) & 0x0f, 0x07);
  }
});

test('a cartridge without a battery, or with nothing to keep, gives no file', () => {
  assert.equal(saveBattery(plain({ type: 0x02 }), NOW), null);
  assert.equal(saveBattery(plain({ ramCode: 0 }), NOW), null);
  assert.throws(() => loadBattery(plain({ type: 0x02 }), new Uint8Array(0x2000), NOW), /This game does not save anything on its cartridge/);
});

test('a file that is too small is refused and changes nothing; a larger one will do', () => {
  const cartridge = plain();
  cartridge.ram.fill(7);
  for (const size of [0, 1, 0x1fff]) assert.throws(() => loadBattery(cartridge, new Uint8Array(size), NOW), (error) => error instanceof BatteryError && /too small/.test(error.message));
  assert.ok(cartridge.ram.every((byte) => byte === 7));
  const larger = new Uint8Array(0x8000).fill(3);
  loadBattery(cartridge, larger, NOW);
  assert.ok(cartridge.ram.every((byte) => byte === 3));
});

test('it is known whether there is something new to keep', () => {
  const cartridge = plain();
  assert.equal(cartridge.unsaved, false);
  send(cartridge, [0xa000, 1]);
  assert.equal(cartridge.unsaved, false, 'the RAM was off');
  send(cartridge, [0x0000, 0x0a]);
  cartridge.read(0xa000);
  assert.equal(cartridge.unsaved, false);
  send(cartridge, [0xa000, 1]);
  assert.equal(cartridge.unsaved, true);
  loadBattery(cartridge, new Uint8Array(0x2000), NOW);
  assert.equal(cartridge.unsaved, false);

  const watch = clocked();
  send(watch, [0x0000, 0x0a], [0x4000, 0x08]);
  assert.equal(watch.unsaved, false);
  send(watch, [0xa000, 5]);
  assert.equal(watch.unsaved, true, 'setting the clock counts');
});

test('a save state that is loaded changes the RAM, so there is something new to keep', () => {
  const gameboy = new GameBoy(plain());
  loadState(gameboy, saveState(gameboy));
  assert.equal(gameboy.cartridge.unsaved, true);
});

// The clock

test('the clock stands behind the RAM: running time, latched time and the moment of saving', () => {
  const cartridge = setClock(clocked(), { seconds: 1, minutes: 2, hours: 3, days: 0x104, overflowed: true });
  cartridge.clock.latched.set([5, 6, 7, 8, 0x41]);
  const file = saveBattery(cartridge, NOW + 0.9);
  assert.equal(file.length, 0x8000 + 48);
  assert.deepEqual(numbers(file, 0x8000), [1, 2, 3, 4, 0x81, 5, 6, 7, 8, 0x41]);
  assert.equal(new DataView(file.buffer).getBigUint64(0x8000 + 40, true), BigInt(NOW));
});

test('the clock goes on while the game is not running', () => {
  const file = saveBattery(setClock(clocked(), { seconds: 30, minutes: 59, hours: 23, days: 6 }), NOW);
  for (const [passed, time] of [[0, [6, 23, 59, 30]], [29, [6, 23, 59, 59]], [30, [7, 0, 0, 0]], [30 + 10 * DAY + 3661, [17, 1, 1, 1]], [0.99, [6, 23, 59, 30]]]) {
    const cartridge = clocked();
    loadBattery(cartridge, file, NOW + passed);
    assert.deepEqual(timeOf(cartridge), time, `after ${passed} seconds`);
    assert.equal(cartridge.clock.overflowed, false);
  }
});

test('the latched time stays as the game last saw it', () => {
  const first = setClock(clocked(), { seconds: 9 });
  first.clock.latched.set([1, 2, 3, 4, 0x81]);
  const second = clocked();
  loadBattery(second, saveBattery(first, NOW), NOW + 1000);
  assert.deepEqual([...second.clock.latched], [1, 2, 3, 4, 0x81]);
});

test('after 512 days the count starts again and says so, and that stays', () => {
  for (const [passed, days, overflowed] of [[11 * DAY, 511, false], [12 * DAY, 0, true], [1100 * DAY, (500 + 1100) % 512, true]]) {
    const cartridge = clocked();
    loadBattery(cartridge, saveBattery(setClock(clocked(), { days: 500 }), NOW), NOW + passed);
    assert.deepEqual([cartridge.clock.days, cartridge.clock.overflowed], [days, overflowed]);
    const later = clocked();
    loadBattery(later, saveBattery(cartridge, NOW), NOW + 1);
    assert.equal(later.clock.overflowed, overflowed);
  }
});

test('a stopped clock stands still, and time does not run backwards', () => {
  const stopped = clocked();
  loadBattery(stopped, saveBattery(setClock(clocked(), { seconds: 5, halted: true }), NOW), NOW + DAY);
  assert.deepEqual([...timeOf(stopped), stopped.clock.halted], [0, 0, 0, 5, true]);
  const early = clocked();
  loadBattery(early, saveBattery(setClock(clocked(), { seconds: 5 }), NOW), NOW - DAY);
  assert.deepEqual(timeOf(early), [0, 0, 0, 5]);
});

test('a time that no clock should show runs on as it would in the cartridge', () => {
  for (const values of [{ seconds: 62 }, { seconds: 60 }, { minutes: 60 }, { hours: 24 }, { minutes: 63 }, { hours: 30, minutes: 58 }, { seconds: 61, minutes: 61, hours: 25, days: 511 }]) {
    for (const passed of [1, 5, 4000, 200000]) {
      const jumped = clocked(), stepped = setClock(clocked(), values);
      loadBattery(jumped, saveBattery(setClock(clocked(), values), NOW), NOW + passed);
      for (let i = 0; i < passed; i++) stepped.clock.nextSecond();
      assert.deepEqual(jumped.clock, stepped.clock, `${JSON.stringify(values)} after ${passed} seconds`);
    }
  }
});

test('files of other emulators: a shorter moment of saving, no clock at all, or no moment', () => {
  const file = saveBattery(setClock(clocked(), { seconds: 5 }), NOW);
  const short = clocked();
  loadBattery(short, file.slice(0, 0x8000 + 44), NOW + 10);
  assert.deepEqual(timeOf(short), [0, 0, 0, 15]);

  const none = clocked();
  file[0] = 0x77;
  loadBattery(none, file.slice(0, 0x8000), NOW + 10);
  assert.deepEqual([none.ram[0], ...timeOf(none)], [0x77, 0, 0, 0, 0]);

  const unknown = clocked();
  loadBattery(unknown, saveBattery(setClock(clocked(), { seconds: 5 }), 0), NOW);
  assert.deepEqual(timeOf(unknown), [0, 0, 0, 5]);
});

test('bits that the clock does not have are left out', () => {
  const file = saveBattery(clocked(), NOW);
  file.fill(0xff, 0x8000, 0x8000 + 40);
  const cartridge = clocked();
  loadBattery(cartridge, file, NOW);
  assert.deepEqual([...cartridge.clock.latched], [0x3f, 0x3f, 0x1f, 0xff, 0xc1]);
  assert.deepEqual([...timeOf(cartridge), cartridge.clock.halted, cartridge.clock.overflowed], [511, 31, 63, 63, true, true]);
});

test('a cartridge with a clock but no RAM keeps the time alone', () => {
  const make = () => makeCartridge({ type: 0x0f, ramCode: 0 });
  const file = saveBattery(setClock(make(), { minutes: 7 }), NOW);
  assert.equal(file.length, 48);
  const cartridge = make();
  loadBattery(cartridge, file, NOW + 1);
  assert.deepEqual(timeOf(cartridge), [0, 0, 7, 1]);
  assert.throws(() => loadBattery(cartridge, new Uint8Array(0), NOW), /too small/);
});
