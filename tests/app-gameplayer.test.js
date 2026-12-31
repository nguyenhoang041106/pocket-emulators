import assert from 'node:assert/strict';
import test from 'node:test';
import { GamePlayer } from '../src/app/gameplayer.js';
import { loadCartridge } from '../src/gameboy/cartridge/load.js';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { waitingRom } from './helpers-games.js';
import { makeCartridge } from './helpers-cartridge.js';

const MS = 1000 / 60;
/** A paused player with a game that waits for pictures (see there), or with a program at 0150. */
function playerWith(program = null, options = {}) {
  const cartridge = program ? makeCartridge({ bytes: { 0x0100: [0x00, 0xc3, 0x50, 0x01], 0x0150: program, ...options.bytes }, banks: options.banks }) : loadCartridge(waitingRom());
  const player = new GamePlayer(new GameBoy(cartridge), { clock: options.clock ?? (() => 0) });
  player.pause();
  if (program) { player.step(); player.step(); } // to 0150
  const { cpu, bus } = player.machine;
  return { player, r: cpu.r, cpu, bus, at: () => cpu.r.pc.toString(16).padStart(4, '0'), tick: (count) => { for (let i = 0; i < count; i++) player.tick(MS); } };
}

test('holding rewind goes back at twice the speed, paused or not, and then the game goes on from there', () => {
  const { player, bus, tick } = playerWith();
  player.play();
  player.hold(new Set(['a']));
  tick(120);
  const { frame } = player.course, count = bus.peek(0xc000);
  player.rewinding = true;
  tick(30);
  assert.ok(Math.abs(frame - player.course.frame - 60) <= 6, `${frame - player.course.frame}`);
  assert.equal(bus.peek(0xc000), (count - (frame - player.course.frame) - 1) & 0xff, 'the game counts right after a frame has begun');
  player.rewinding = false;
  const then = player.course.frame;
  tick(30);
  assert.ok(Math.abs(player.course.frame - then - 30) <= 1);
  player.pause();
  player.rewinding = true;
  tick(30);
  assert.ok(Math.abs(player.course.frame - then + 30) <= 7);
  assert.equal(player.playing, false);
  tick(200);
  assert.equal(player.course.frame, 0);
  assert.equal(player.canGoBack, false);
});
test('nothing is heard of what is played again to go back', () => {
  const heard = [], player = new GamePlayer(new GameBoy(loadCartridge(waitingRom())), { heard: ({ bus }) => heard.push(bus.sound.take().length) });
  for (let i = 0; i < 20; i++) player.tick(MS);
  const before = heard.length;
  player.rewinding = true;
  for (let i = 0; i < 3; i++) player.tick(MS);
  assert.equal(heard.length, before);
  player.frameBack();
  assert.equal(player.machine.bus.sound.take().length, 0);
  player.rewinding = false; player.play(); player.tick(MS);
  assert.ok(Math.abs(heard.at(-1) - 2 * 65536 / 60) < 80, `${heard.at(-1)}`);
});
test('buttons reach the game with the next frame', () => {
  const { player, bus } = playerWith();
  player.hold(new Set(['left']));
  player.frame();
  player.frame();
  assert.equal(bus.buttons.held[0x10], 0x02);
  player.hold(new Set());
  player.step();
  assert.equal(bus.buttons.held[0x10], 0);
});

test('what a slow picture leaves undone is made up for by the next ones, up to three pictures', () => {
  let now = 0, cost = 0; // milliseconds that every look at the clock takes
  const { player, tick } = playerWith(null, { clock: () => { now += cost; return now; } });
  const passed = (count) => { const { frame } = player.course; tick(count); return player.course.frame - frame; };
  player.play();
  tick(10);
  cost = 12; // only one piece of each picture is done
  const slow = passed(2);
  cost = 0;
  const both = slow + passed(20);
  assert.ok(slow <= 1 && both >= 21 && both <= 23, `${slow}, ${both}`);
  cost = 12;
  tick(100);
  cost = 0;
  const after = passed(20);
  assert.ok(after >= 22 && after <= 24, `${after}`);
  player.fast = true;
  cost = 12;
  tick(10);
  cost = 0;
  player.fast = false;
  const calm = passed(20);
  assert.ok(calm >= 19 && calm <= 21, `after going fast it owes nothing: ${calm}`);
});

// Steps

const CALLS = [
  0x06, 0x05, //       0150: ld b,5
  0xcd, 0x60, 0x01, // 0152: call 0160
  0xc5, 0xc1, //       0155: push bc; pop bc
  0xff, //             0157: rst 38
  0x18, 0xfe, //       0158: jr 0158
  0, 0, 0, 0, 0, 0,
  0xc5, //             0160: push bc
  0xcd, 0x70, 0x01, // 0161: call 0170
  0xc1, //             0164: pop bc
  0xb7, 0xc0, //       0165: or a; ret nz
  0xc9, //             0167: ret
  0, 0, 0, 0, 0, 0, 0, 0,
  0x05, 0x20, 0xfd, 0xc9, // 0170: dec b; jr nz,0170; ret
];
const withCalls = () => playerWith(CALLS, { bytes: { 0x0038: [0x0c, 0xc9] } });

test('steps on and back, by instructions', () => {
  const { player, at, r } = withCalls();
  assert.equal(at(), '0150');
  player.step(); assert.equal(at(), '0152'); assert.equal(r.b, 5);
  player.step(); assert.equal(at(), '0160');
  player.stepBack(); assert.equal(at(), '0152');
  player.stepBack(); assert.equal(at(), '0150'); assert.equal(r.b, 0);
  player.stepBack(); player.stepBack(); assert.equal(at(), '0100');
  assert.equal(player.stepBack(), false);
});
test('a call can be stepped over, which includes RST, while PUSH is a step like others', () => {
  const { player, at, r } = withCalls();
  player.step();
  player.stepOver(); assert.equal(at(), '0155'); assert.equal(r.sp, 0xfffe);
  player.stepOver(); assert.equal(at(), '0156');
  player.stepOver(); assert.equal(at(), '0157');
  player.stepOver(); assert.equal(at(), '0158'); assert.equal(r.c, 0x14);
  player.stepBack(); assert.equal(at(), '0039', 'back is always one step');
});
test('out of a subroutine goes to its return, whatever is on the stack and whatever it calls', () => {
  const { player, at } = withCalls();
  player.step(); player.step(); player.step();
  assert.equal(at(), '0161');
  player.stepOut(); assert.equal(at(), '0155');
});
test('stepping over an interrupt runs its routine to the end', () => {
  const { player, at, bus } = playerWith([0xfb, 0x00, 0x00, 0x00, 0x18, 0xfe], { bytes: { 0x0050: [0x00, 0xd9] } });
  bus.interruptsOn = 0x04;
  bus.poke(0xff0f, 0x04);
  player.changed();
  player.step(); player.step();
  assert.equal(at(), '0152');
  player.stepOver();
  assert.equal(at(), '0152');
  assert.equal(bus.interrupts(), 0);
});
test('waiting in HALT is one step, to its end or that of the picture, and one step back', () => {
  const { player, at, cpu } = playerWith();
  while (!cpu.halted) player.step();
  assert.equal(at(), '0167');
  player.step(); assert.equal(at(), '0040');
  player.stepBack(); assert.equal(at(), '0167'); assert.equal(cpu.halted, true);
  player.stepBack(); assert.equal(at(), '0166'); assert.equal(cpu.halted, false);
});
test('a whole frame on and back', () => {
  const { player, bus } = playerWith();
  player.frame(); player.frame();
  assert.equal(bus.ppu.frames, 2);
  player.step();
  player.frameBack(); assert.equal(player.course.frame, 2); assert.equal(player.course.atFrameStart, true);
  player.frameBack(); assert.equal(player.course.frame, 1);
});

// Breakpoints

test('a game stops at a breakpoint and goes on from there', () => {
  const { player, at, tick, bus } = playerWith();
  const seen = [];
  player.breakpoints.add(player.placeOf(0x0190));
  for (let i = 0; i < 3; i++) { player.play(); tick(10); seen.push([at(), bus.peek(0xc000), player.playing, player.isAtBreakpoint()]); }
  assert.deepEqual(seen, [['0190', 0, false, true], ['0190', 0, false, true], ['0190', 0, false, true]]);
  assert.equal(player.course.frame, 3);
});
test('behind HALT it stops when the waiting begins, and only once', () => {
  const { player, at, tick, cpu } = playerWith();
  player.breakpoints.add(player.placeOf(0x0167));
  player.play(); tick(10);
  assert.equal(at(), '0167');
  assert.equal(cpu.halted, true);
  const { frame } = player.course;
  player.play(); tick(10);
  assert.equal(at(), '0167');
  assert.equal(cpu.halted, false, 'the interrupt has come back to it');
  assert.equal(player.course.frame - frame, 1);
});
test('a breakpoint belongs to its bank', () => {
  // ld a,2; ld (2000),a; call 4000; ld a,3; ld (2000),a; call 4000; jr on
  const code = [0x3e, 0x02, 0xea, 0x00, 0x20, 0xcd, 0x00, 0x40, 0x3e, 0x03, 0xea, 0x00, 0x20, 0xcd, 0x00, 0x40, 0x18, 0xfe];
  const { player, at, tick, r } = playerWith(code, { banks: 4, bytes: { 0x0147: 0x01, 0x8000: [0x0e, 0x22, 0xc9], 0xc000: [0x0e, 0x33, 0xc9] } });
  player.breakpoints.add(0xc002); // the RET in the third bank
  player.play(); tick(5);
  assert.equal(at(), '4002');
  assert.equal(r.c, 0x33);
  assert.equal(player.placeOf(0x4002), 0xc002);
  assert.notEqual(player.placeOf(0xc002), 0xc002, 'the memory is another place than the game');
});
test('back to the last breakpoint before now', () => {
  const { player, at, tick } = playerWith();
  player.play(); tick(20); player.pause();
  const { time, frame } = player.course;
  player.breakpoints.add(player.placeOf(0x0190));
  assert.equal(player.backToBreakpoint(), true);
  assert.equal(at(), '0190');
  assert.ok(player.course.time < time && player.course.frame >= frame - 1);
  const then = player.course.frame;
  assert.equal(player.backToBreakpoint(), true);
  assert.equal(player.course.frame, then - 1);
});
test('if none was reached it stays, and looks no longer than a moment', () => {
  let now = 0;
  const { player, tick } = playerWith(null, { clock: () => now });
  player.play(); tick(600); player.pause();
  const { time } = player.course;
  player.breakpoints.add(player.placeOf(0x0000));
  assert.equal(player.backToBreakpoint(), false);
  assert.equal(player.course.time, time);
  assert.equal(player.looked, player.course.frame, 'all of it');
  const slow = playerWith(null, { clock: () => { now += 100; return now; } });
  while (slow.player.course.frame < 600) slow.player.frame();
  slow.player.breakpoints.add(0);
  assert.equal(slow.player.backToBreakpoint(), false);
  assert.ok(slow.player.looked > 60 && slow.player.looked < 300, `${slow.player.looked}`);
  assert.equal(slow.player.course.frame, 600);
});
test('a moment that is loaded begins a new history', () => {
  const { player } = playerWith(), other = playerWith().player;
  for (let i = 0; i < 5; i++) player.frame();
  other.frame();
  other.load(player.machine.save());
  assert.equal(other.canGoBack, false);
  assert.equal(other.machine.bus.ppu.frames, 5);
  other.frame();
  other.frameBack();
  assert.equal(other.machine.bus.ppu.frames, 5);
});
test('a change by hand is still there after going on and back', () => {
  const { player, r } = playerWith();
  player.frame(); player.step();
  r.b = 0x77; player.history.mark();
  player.step(); player.stepBack();
  assert.equal(r.b, 0x77);
});
