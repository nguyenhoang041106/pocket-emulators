import test from 'node:test';
import assert from 'node:assert/strict';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { loadCartridge } from '../src/gameboy/cartridge/load.js';
import { pack, unpack, MomentError } from '../src/shared/moment.js';
import { makeRom } from './helpers-cartridge.js';

const LINE = 114;

const machineOf = (gameboy) => (gameboy.isColor ? 'Game Boy Color' : 'Game Boy');
const saveState = (gameboy) => pack(machineOf(gameboy), gameboy.cartridge.id, gameboy.save());
const loadState = (gameboy, state) => gameboy.load(unpack(state, machineOf(gameboy), gameboy.cartridge.id, gameboy.save()));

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

test('what the channels were playing is heard at once after loading', () => {
  const first = run(start(), 100000), again = start();
  first.bus.poke(0xff12, 0xf0);
  while (first.bus.sound.level(0) !== 15) first.step();
  loadState(again, saveState(first));
  assert.equal(again.bus.sound.level(0), 15);
  assert.equal(again.bus.sound.mixer.left, first.bus.sound.mixer.left);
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

test('a state of another game, or of the other Game Boy, is refused and changes nothing', () => {
  const gameboy = run(start(), 5000), before = saveState(gameboy);
  for (const other of [start({ title: 'OTHER' }), start({ bytes: { 0x7000: 1 } }), new GameBoy(loadCartridge(busyRom()), { color: true })]) {
    assert.throws(() => loadState(gameboy, saveState(other)), MomentError);
    same(saveState(gameboy), before);
  }
});

// What only the Color has

const COLOR_BUSY = [
  0xf3, 0x31, 0xfe, 0xff,
  0x3e, 0x01, 0xe0, 0x4d, 0x10, 0x00, // to double speed
  ...[[0x51, 0xc0], [0x52, 0x00], [0x53, 0x08], [0x54, 0x00], [0x68, 0x80], [0x6a, 0x80]].flatMap(([to, value]) => [0x3e, value, 0xe0, to]),
  // the loop
  0xf0, 0x04, 0x21, 0x00, 0xd0, 0x6f, 0x77, // the divider to d0xx
  0xe0, 0x70, 0xe0, 0x4f, 0xe0, 0x69, 0xe0, 0x6b, // and as a bank, and as a colour
  0x21, 0x00, 0x98, 0x6f, 0x77, // to the map
  0xf0, 0x55, 0x3c, 0x20, 0x04, 0x3e, 0xff, 0xe0, 0x55, // the copy anew if it has ended
  0x18, 0x00,
];
COLOR_BUSY[COLOR_BUSY.length - 1] = 0x100 - (COLOR_BUSY.length - 34);
const colorRom = () => makeRom({ type: 0x1b, banks: 8, ramCode: 3, bytes: { 0x0143: 0x80, 0x0100: [0x00, 0xc3, 0x50, 0x01], 0x0150: COLOR_BUSY } });
const startColor = () => new GameBoy(loadCartridge(colorRom()));

test('a game for the Color goes on from a saved state as well', () => {
  const first = startColor(), moments = [], seen = new Set();
  for (let i = 0; i < 160; i++) {
    run(first, 1 + ((i * 7919) % 2203));
    seen.add(`${first.bus.gameBank}`).add(`copy ${first.bus.blocks.left > 0}`).add(`speed ${first.bus.doubleSpeed}`).add(`screen ${first.bus.screenBank}`);
    if (i % 4 === 0) moments.push([saveState(first), first.cpu.cycles]);
  }
  for (const what of ['4096', '28672', 'copy true', 'speed true', 'speed false', 'screen 0', 'screen 8192']) assert.ok(seen.has(what), what);
  assert.ok(new Set(first.bus.palettes.background).size > 10);
  assert.ok(new Set(first.bus.ppu.screen).size > 4, 'the picture');
  const end = first.cpu.cycles, last = saveState(first);
  moments.forEach(([state, cycles], i) => {
    const again = run(startColor(), i * 100);
    loadState(again, state);
    same(saveState(again), state, 'saved again at once');
    run(again, end - cycles);
    same(saveState(again), last, `from cycle ${cycles}`);
  });
});

// So that nothing is forgotten

test('every field of the machine is saved or known to need no saving', () => {
  const fixed = {
    gameboy: ['cartridge', 'bus', 'cpu', 'isColor'],
    cpu: ['r', 'bus'],
    bus: ['io', 'ppu', 'palettes', 'blocks', 'timer', 'buttons', 'link', 'sound', 'cartridge', 'processor', 'isColor'],
    io: ['writable', 'alwaysOne'], palettes: ['r'], blocks: ['r', 'bus'],
    ppu: ['vram', 'oam', 'r', 'palettes', 'isColor'],
    timer: ['r'], link: ['r', 'isColor'], sound: ['r', 'isColor', 'channels', 'square1', 'square2', 'wave', 'noise', 'mixer'], square1: ['r', 'first'], square2: ['r', 'first'], wave: ['r'], noise: ['r'],
    cartridge: ['rom', 'header', 'warnings', 'id', 'unsaved', 'clock', 'lowBits', 'bankBits'],
  };
  for (const type of [0x00, 0x03, 0x06, 0x10, 0x1e]) {
    const gameboy = start({ type }), saved = Object.keys(gameboy.save());
    const { bus, cpu, cartridge } = gameboy;
    const machine = { gameboy, cpu, registers: cpu.r, bus, io: bus.io, ppu: bus.ppu, palettes: bus.palettes, blocks: bus.blocks, timer: bus.timer, link: bus.link, sound: bus.sound, square1: bus.sound.square1, square2: bus.sound.square2, wave: bus.sound.wave, noise: bus.sound.noise, cartridge, ...(cartridge.clock && { clock: cartridge.clock }) };
    for (const [name, part] of Object.entries(machine)) {
      const own = saved.filter((key) => key.startsWith(`${name}.`)).map((key) => key.split('.')[1]);
      assert.deepEqual([...own, ...(fixed[name] ?? []).filter((key) => key in part)].sort(), Object.keys(part).sort(), `${name} with type ${type}`);
    }
  }
});
