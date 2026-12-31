import assert from 'node:assert/strict';
import test from 'node:test';
import { loadCartridge } from '../src/gameboy/cartridge/load.js';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { Run } from '../src/gameboy/run.js';
import { History } from '../src/shared/history.js';
import { busyRom, waitingRom } from './helpers-games.js';
import { makeCartridge } from './helpers-cartridge.js';

const machineWith = (rom, options) => new GameBoy(loadCartridge(rom), options);
const ALL = ['up', 'down', 'left', 'right', 'a', 'b', 'select', 'start'];
const wish = (frame) => new Set(ALL.filter((_, at) => (frame * 2654435761) >>> 13 + at & 1));
/** All that makes a difference for the way from here, as text. */
const look = (run) => JSON.stringify([run.save(), run.gameboy.bus.buttons.held, run.gameboy.bus.io.values], (_, v) => (ArrayBuffer.isView(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64') : v instanceof Set ? [...v] : v));
const runOf = (...from) => new Run(machineWith(...from));

test('a frame goes from one finished picture to the next', () => {
  const run = runOf(busyRom()), { bus } = run.gameboy;
  while (run.frame < 1) run.step();
  for (let frame = 1; frame < 6; frame++) {
    assert.equal(run.frame, frame);
    assert.equal(bus.ppu.frames, frame);
    assert.equal(run.atFrameStart, true);
    const before = bus.cycles;
    do run.step(); while (!run.atFrameStart);
    assert.ok(Math.abs((bus.cycles - before) * 4 - 70224) < 100, `${bus.cycles - before}`);
  }
});
test('a frame is as long at double speed, and while the screen is off', () => {
  const bytes = { 0x0100: [0x3e, 0x01, 0xe0, 0x4d, 0x10, 0x00, 0xaf, 0xe0, 0x40, 0x18, 0xfe] }; // double speed; screen off; for ever
  const run = new Run(new GameBoy(makeCartridge({ bytes }), { color: true })), { bus } = run.gameboy;
  while (run.frame < 4) run.step();
  assert.equal(bus.doubleSpeed, true);
  const before = bus.cycles, { frames } = bus.ppu;
  while (run.frame < 14) run.step();
  assert.equal(bus.ppu.frames, frames);
  const dots = (bus.cycles - before) * 2 / 10;
  assert.ok(dots >= 70224 && dots < 71000, `${dots}`);
});
test('a step hands back its dots', () => {
  const run = runOf(waitingRom());
  assert.equal(run.step(), 4); // nop
  assert.equal(run.step(), 16); // jp
  assert.equal(run.time, 2);
});
test('the wish is taken when a frame begins, and all of it at once', () => {
  const run = runOf(waitingRom()), { buttons } = run.gameboy.bus;
  run.wish = new Set(['a', 'left']);
  run.step();
  assert.deepEqual(buttons.held, { 0x10: 0x02, 0x20: 0x01 });
  run.wish = new Set(['b']);
  while (!run.atFrameStart) { run.step(); assert.deepEqual(buttons.held, { 0x10: 0x02, 0x20: 0x01 }); }
  run.step();
  assert.deepEqual(buttons.held, { 0x10: 0, 0x20: 0x02 });
});
test('it knows whether it goes on waiting in HALT', () => {
  const run = runOf(waitingRom()), { cpu } = run.gameboy;
  while (cpu.r.pc !== 0x0167) run.step();
  assert.equal(cpu.halted, true);
  assert.equal(run.waited, false, 'it has only just begun');
  run.step();
  assert.equal(run.waited, true);
  while (run.waited) run.step();
  assert.equal(cpu.r.pc, 0x0040);
});

for (const [name, rom, options] of [['a busy game', busyRom()], ['one that waits', waitingRom()], ['one on a Color', busyRom(), { color: true }]]) {
  test(`going back one frame at a time shows every moment again: ${name}`, () => {
    const run = runOf(rom, options), history = new History(run, { every: 6 }), seen = [look(run)];
    for (let frame = 0; frame < 40; frame++) { history.runFrame(wish(frame)); seen.push(look(run)); }
    for (let frame = 39; frame >= 0; frame--) {
      assert.ok(history.back(1));
      assert.ok(look(run) === seen[frame], `frame ${frame}`);
    }
    assert.equal(history.back(1), false);
  });
}
test('going back a step at a time, also into HALT and out of it', () => {
  const run = runOf(waitingRom()), history = new History(run, { every: 2 }), seen = [];
  while (run.frame < 2) history.step(wish(run.frame));
  for (let step = 0; step < 300; step++) { seen.push(look(run)); history.step(wish(run.frame)); }
  while (seen.length) { assert.ok(history.stepBack()); assert.ok(look(run) === seen.pop(), `step ${seen.length}`); }
});
test('the other buttons that are held when it goes back make no trace', () => {
  const run = runOf(waitingRom()), history = new History(run, { every: 3 });
  for (let frame = 0; frame < 9; frame++) history.runFrame(new Set());
  const seen = look(run), count = run.gameboy.bus.peek(0xc001);
  for (let frame = 0; frame < 5; frame++) history.runFrame(new Set(['a', 'down']));
  assert.ok(run.gameboy.bus.peek(0xc001) > count, 'the game does notice them');
  history.back(5);
  assert.ok(look(run) === seen);
});
test('what has not changed since the last moment is not kept twice', () => {
  const run = runOf(waitingRom(), { color: true });
  const first = run.save();
  run.wish = new Set(['a']);
  while (run.frame < 10) run.step();
  const then = run.save(first);
  assert.equal(then.game['bus.oam'], first.game['bus.oam']);
  assert.equal(then.game['bus.vram'], first.game['bus.vram']);
  assert.notEqual(then.game['bus.wram'], first.game['bus.wram'], 'the stack and the numbers have');
  assert.equal(then.game['ppu.next'], then.game['ppu.screen'], 'nor is a picture that is there two times');
  const alone = run.save();
  assert.deepEqual(alone, then);
  assert.notEqual(alone.game['bus.oam'], first.game['bus.oam']);
});
test('a moment is not touched by what comes after it', () => {
  const run = runOf(busyRom()), first = run.save(), again = runOf(busyRom()).save();
  for (let i = 0; i < 200000; i++) run.step();
  assert.deepEqual(first, again);
  run.load(first);
  assert.deepEqual(run.save(), again);
});
