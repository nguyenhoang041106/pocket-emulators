import test from 'node:test';
import assert from 'node:assert/strict';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { loadCartridge } from '../src/gameboy/cartridge/load.js';
import { saveState, loadState, StateError } from '../src/gameboy/state.js';
import { crc32 } from '../src/shared/crc32.js';
import { makeRom } from './helpers-cartridge.js';

const LINE = 114;

// A little game that keeps everything busy: the timer, sprites and window, a copy
// of the sprites in every picture, the banks and the RAM of the cartridge, sound.
const BUSY = [
  0x31, 0xfe, 0xff, // ld sp,fffe
  0x21, 0x00, 0x02, 0x11, 0x80, 0xff, 0x06, 0x0a, 0x2a, 0x12, 0x1c, 0x05, 0x20, 0xfa, // the copy routine goes to ff80
  0x3e, 0x0a, 0xea, 0x00, 0x00, // RAM on
  ...[[0x06, 0xf3], [0x07, 0x05], [0xff, 0x05], [0x4a, 0x20], [0x4b, 0x30], [0x12, 0xf3], [0x11, 0x20], [0x14, 0xc7], [0x40, 0xf3]].flatMap(([to, value]) => [0x3e, value, 0xe0, to]),
  0xfb, // ei
  // the loop
  0xf0, 0x04, 0x5f, 0x16, 0xc1, 0x12, // a byte from the divider to c1xx
  0xea, 0x00, 0x20, 0xfa, 0x00, 0x40, // another bank, and its first byte
  0x26, 0xa0, 0x6b, 0x86, 0x77, // added to the RAM of the cartridge
  0x26, 0x98, 0x77, 0x26, 0x80, 0x77, // to the map and the tiles of the picture
  0xe0, 0x43, 0xf0, 0x26, 0x26, 0xc2, 0x77, // the scrolling; the sound channels
  0x18, 0xe1 + 0x00,
];
BUSY[BUSY.length - 1] = 0x100 - (BUSY.length - BUSY.indexOf(0xfb) - 1);
const COPY = [0x3e, 0xc1, 0xe0, 0x46, 0x3e, 0x28, 0x3d, 0x20, 0xfd, 0xc9];
const busyRom = (options = {}) => makeRom({ type: 0x03, banks: 8, ramCode: 3, ...options, bytes: {
  0x0100: [0x00, 0xc3, 0x50, 0x01], 0x0150: BUSY, 0x0200: COPY,
  0x0040: [0xf5, 0xcd, 0x80, 0xff, 0xf1, 0xd9], 0x0050: [0xf5, 0xf0, 0x42, 0x3c, 0xe0, 0x42, 0xf1, 0xd9], ...options.bytes,
} });
const start = (options) => new GameBoy(loadCartridge(busyRom(options)));
const run = (gameboy, cycles) => { const end = gameboy.cpu.cycles + cycles; while (gameboy.cpu.cycles < end) gameboy.step(); return gameboy; };
const same = (a, b, message) => assert.ok(Buffer.from(a).equals(Buffer.from(b)), message);

test('the game used here does keep everything busy', () => {
  const { bus, cartridge, cpu } = run(start(), 40 * 154 * LINE);
  assert.ok(new Set(bus.ppu.screen).size > 1, 'the picture');
  assert.ok(new Set(cartridge.ram).size > 10, 'the RAM of the cartridge');
  assert.ok(new Set(bus.oam).size > 10, 'the sprites');
  assert.ok(bus.io.values[0x42] > 5, 'the timer');
  assert.ok(cpu.r.sp > 0xff00);
});

test('a game goes on from a saved state as it did the first time, wherever it was', () => {
  const first = start();
  const moments = [];
  let copying = 0, drawing = 0, scanning = 0;
  for (let i = 0; i < 200; i++) {
    run(first, 1 + ((i * 7919) % 1201));
    copying += first.bus.dmaBusy; drawing += first.bus.ppu.mode === 3; scanning += first.bus.ppu.mode === 2;
    if (i % 4 === 0) moments.push([saveState(first), first.cpu.cycles]);
  }
  assert.ok(copying > 0 && drawing > 0 && scanning > 0);
  const end = first.cpu.cycles, last = saveState(first);
  moments.forEach(([state, cycles], i) => {
    const again = start();
    run(again, i * 100); // it does not matter what the machine did before
    loadState(again, state);
    assert.equal(again.cpu.cycles, cycles);
    same(saveState(again), state, 'saved again at once');
    run(again, end - cycles);
    same(saveState(again), last, `from cycle ${cycles}`);
  });
});

test('all the kinds of cartridge can be saved', () => {
  for (const type of [0x00, 0x03, 0x06, 0x10, 0x13, 0x1b]) {
    const rom = { type, banks: type ? 8 : 2, ramCode: type === 0x06 || type === 0 ? 0 : 3 };
    const first = run(start(rom), 50000);
    const state = saveState(first);
    const again = start(rom);
    loadState(again, state);
    same(saveState(run(again, 70000)), saveState(run(first, 70000)), `type ${type}`);
  }
});

test('the clock of a cartridge is part of the state', () => {
  const rom = { type: 0x10, ramCode: 3 }, first = start(rom), { clock } = first.cartridge;
  Object.assign(clock, { seconds: 59, minutes: 58, hours: 23, days: 300, cycles: 77, overflowed: true });
  clock.latch();
  clock.halted = true;
  const state = saveState(first), again = start(rom);
  loadState(again, state);
  assert.deepEqual(again.cartridge.clock, clock);
  assert.notEqual(again.cartridge.clock, clock);
});

test('waiting after HALT and STOP, and being hung up, are part of the state', () => {
  for (const name of ['halted', 'stopped', 'locked', 'repeats', 'ime', 'imeSoon']) {
    const first = start(), again = start();
    first.cpu[name] = true;
    loadState(again, saveState(first));
    assert.equal(again.cpu[name], true, name);
    loadState(again, saveState(start()));
    assert.equal(again.cpu[name], false, name);
  }
});

test('a state is a copy: going on does not change it, nor the machine it came from', () => {
  const first = run(start(), 100000), state = saveState(first), kept = state.slice();
  run(first, 50000);
  same(state, kept);
  const after = saveState(first), again = start();
  loadState(again, state);
  run(again, 1000);
  same(state, kept);
  same(saveState(first), after);
});

test('the memory stays in its place, so the picture shows what was loaded', () => {
  const first = run(start(), 100000), again = start();
  const { bus, cartridge } = again, places = [bus.vram, bus.oam, bus.io.values, bus.ppu.screen, cartridge.ram];
  loadState(again, saveState(first));
  assert.deepEqual([bus.vram, bus.oam, bus.io.values, bus.ppu.screen, cartridge.ram].map((place, i) => place === places[i]), Array(5).fill(true));
  assert.equal(bus.ppu.vram, bus.vram);
  assert.equal(bus.ppu.r, bus.io.values);
});

test('the buttons are those that are held now, not those of the state', () => {
  const first = start();
  first.bus.poke(0xff00, 0x10); // the half with A
  first.press('a');
  const held = saveState(first);
  first.release('a');
  const free = saveState(first);

  const again = start();
  loadState(again, held);
  assert.equal(again.bus.peek(0xff00) & 0x0f, 0x0f, 'A is not held any more');
  again.press('b');
  loadState(again, free);
  assert.equal(again.bus.peek(0xff00) & 0x0f, 0x0d, 'B is held');
  again.release('b');
  assert.equal(again.bus.peek(0xff00) & 0x0f, 0x0f);
});

// What is refused

const refuses = (gameboy, bytes, message) => {
  const before = saveState(gameboy);
  assert.throws(() => loadState(gameboy, bytes), (error) => error instanceof StateError && message.test(error.message), String(message));
  same(saveState(gameboy), before, 'the machine is as it was');
};
/** Changes what the state says about itself, with a right checksum. */
function rewrite(state, change) {
  const size = new DataView(state.buffer, state.byteOffset).getUint32(8, true);
  const text = JSON.parse(new TextDecoder().decode(state.subarray(12, 12 + size)));
  change(text);
  const json = new TextEncoder().encode(JSON.stringify(text)), rest = state.subarray(12 + size);
  const bytes = new Uint8Array(12 + json.length + rest.length), view = new DataView(bytes.buffer);
  bytes.set(state.subarray(0, 4));
  view.setUint32(8, json.length, true);
  bytes.set(json, 12);
  bytes.set(rest, 12 + json.length);
  view.setUint32(4, crc32(bytes.subarray(8)), true);
  return bytes;
}

test('a file that is no save state is refused', () => {
  const gameboy = run(start(), 5000);
  for (const bytes of [new Uint8Array(0), new Uint8Array(11), new Uint8Array(5000), busyRom()]) refuses(gameboy, bytes, /not a save state/);
});

test('a damaged state is refused, wherever the damage is', () => {
  const gameboy = run(start(), 5000), state = saveState(run(start(), 100000));
  for (const at of [4, 7, 8, 11, 12, 100, 1000, 30000, state.length - 1]) {
    const bytes = state.slice();
    bytes[at] ^= 0x10;
    refuses(gameboy, bytes, /damaged/);
  }
  for (const length of [12, 13, 1000, state.length - 1]) refuses(gameboy, state.slice(0, length), /damaged/);
  refuses(gameboy, new Uint8Array([...state, 0]), /damaged/);
});

test('the state of another game is refused', () => {
  const gameboy = run(start(), 5000);
  refuses(gameboy, saveState(start({ title: 'OTHER' })), /another game/);
  refuses(gameboy, saveState(start({ bytes: { 0x7000: 1 } })), /another game/);
});

test('a state of another version of the emulator is refused', () => {
  const gameboy = run(start(), 5000);
  refuses(gameboy, rewrite(saveState(gameboy), (text) => { text.format = 2; }), /another version/);
  loadState(gameboy, rewrite(saveState(gameboy), () => {}));
});

test('a state that says something impossible is refused', () => {
  const gameboy = run(start(), 5000), state = saveState(gameboy);
  const wrong = [
    (text) => { delete text.parts; }, (text) => { delete text.parts.cpu; }, (text) => { delete text.parts.timer.counter; },
    (text) => { text.parts.cpu.ime = 1; }, (text) => { text.parts.registers.a = '3'; }, (text) => { text.parts.registers.a = 1.5; },
    (text) => { text.parts.registers.a = null; }, (text) => { text.parts.ppu.objects = [1, 'x']; }, (text) => { text.parts.ppu.objects = 3; },
    (text) => { text.parts.ppu.objects = [40]; }, (text) => { text.parts.ppu.objects = [-1]; }, (text) => { text.parts.ppu.objectTile = 'x'; },
  ];
  for (const change of wrong) refuses(gameboy, rewrite(state, change), /damaged/);
  refuses(gameboy, rewrite(state, (text) => { text.parts = null; }), /damaged/);
});

test('the first and the last sprite may be on the line that is being drawn', () => {
  const gameboy = run(start(), 5000);
  loadState(gameboy, rewrite(saveState(gameboy), (text) => { text.parts.ppu.objects = [0, 39]; }));
  assert.deepEqual([...gameboy.bus.ppu.objects], [0, 39]);
});

// So that nothing is forgotten

test('every field of the machine is saved or known to need no saving', () => {
  const fixed = {
    gameboy: ['cartridge', 'bus', 'cpu'],
    cpu: ['r', 'bus'],
    bus: ['io', 'ppu', 'timer', 'buttons', 'link', 'sound', 'cartridge'],
    ppu: ['vram', 'oam', 'r'],
    timer: ['r'], link: ['r'], sound: ['r'],
    cartridge: ['rom', 'header', 'warnings', 'id', 'unsaved', 'clock', 'lowBits', 'bankBits'],
  };
  for (const type of [0x00, 0x03, 0x06, 0x10, 0x1e]) {
    const gameboy = start({ type }), state = saveState(gameboy);
    const size = new DataView(state.buffer).getUint32(8, true);
    const { parts, memory } = JSON.parse(new TextDecoder().decode(state.subarray(12, 12 + size)));
    const { bus, cpu, cartridge } = gameboy;
    const machine = { gameboy, cpu, registers: cpu.r, bus, io: bus.io, ppu: bus.ppu, timer: bus.timer, link: bus.link, sound: bus.sound, cartridge, ...(cartridge.clock && { clock: cartridge.clock }) };
    for (const [name, part] of Object.entries(machine)) {
      const saved = [...Object.keys(parts[name] ?? {}), ...memory.filter(([place]) => place.startsWith(`${name}.`)).map(([place]) => place.split('.')[1])];
      assert.deepEqual([...saved, ...(fixed[name] ?? []).filter((key) => key in part)].sort(), Object.keys(part).sort(), `${name} with type ${type}`);
    }
  }
});
