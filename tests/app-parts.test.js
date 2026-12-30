import assert from 'node:assert/strict';
import test from 'node:test';
import { Player } from '../src/app/player.js';
import { keyFor, KEYS } from '../src/app/keys.js';
import { listing } from '../src/chip8/listing.js';
import { colourise } from '../src/app/colourise.js';
import { fade } from '../src/app/picture.js';
import { assemble } from '../src/chip8/assembler.js';
import { Chip8 } from '../src/chip8/chip8.js';

const COUNT = 'loop: add v0, 1\ncall sub\nse v0, 0\njp loop\njp loop\nsub: add v1, 1\nadd v1, 1\nret';
const machine = (source = COUNT, options = {}) => new Chip8(assemble(source).bytes, { speed: 10, ...options });
function player(source, options) {
  const heard = [], p = new Player({ heard: (m) => heard.push(m.frame) });
  p.open(machine(source, options));
  return { p, heard, tick: (count, ms = 1000 / 60) => { for (let i = 0; i < count; i++) p.tick(ms); } };
}

test('a second of time is sixty frames, however often the page asks', () => {
  for (const ms of [1000 / 60, 1000 / 144, 1000 / 30]) {
    const { p, heard } = player();
    for (let t = 0; t < 1000 - 1e-6; t += ms) p.tick(ms);
    assert.ok(Math.abs(p.machine.frame - 60) <= 1, `${p.machine.frame}`);
    assert.equal(heard.length, p.machine.frame);
  }
});
test('after a long pause of the page the program does not race to catch up', () => {
  const { p } = player();
  p.tick(60000);
  assert.ok(p.machine.frame <= 4);
});
test('a paused program stays, and goes on by frames and steps', () => {
  const { p, tick } = player();
  tick(10); p.pause(); const { frame } = p.machine; tick(10);
  assert.equal(p.machine.frame, frame);
  p.frame(); assert.equal(p.machine.frame, frame + 1);
  const { time } = p.machine;
  p.step(); assert.equal(p.machine.time, time + 1);
  p.stepBack(); p.stepBack(); assert.equal(p.machine.time, time - 1);
  p.frameBack(); assert.equal(p.machine.frame, frame, 'to the start of this frame');
  p.frameBack(); assert.equal(p.machine.frame, frame - 1);
  p.play(); tick(5); assert.ok(p.machine.frame > frame);
});
test('holding rewind goes back until the start, and letting go plays on', () => {
  const { p, tick, heard } = player();
  tick(100); const sounds = heard.length;
  p.rewinding = true; tick(20);
  assert.ok(p.machine.frame < 70);
  assert.equal(heard.length, sounds, 'nothing is heard going back');
  tick(200); assert.equal(p.machine.frame, 0);
  p.rewinding = false; tick(10); assert.ok(p.machine.frame >= 9);
});
test('fast is much faster and silent', () => {
  const { p, tick, heard } = player();
  p.fast = true; tick(10);
  assert.ok(p.machine.frame >= 50);
  assert.equal(heard.length, 0);
});
test('a breakpoint stops the program before the instruction, each time it comes there', () => {
  const { p, tick } = player();
  p.breakpoints.add(0x202);
  tick(1);
  assert.deepEqual([p.playing, p.machine.pc, p.machine.v[0]], [false, 0x202, 1]);
  p.play(); tick(1);
  assert.deepEqual([p.playing, p.machine.pc, p.machine.v[0]], [false, 0x202, 2]);
  assert.equal(p.backToBreakpoint(), true);
  assert.deepEqual([p.machine.pc, p.machine.v[0]], [0x202, 1]);
  assert.equal(p.backToBreakpoint(), false);
});
test('a breakpoint at a sprite or a key counts once, not in every frame of waiting', () => {
  const { p, tick } = player('ld v1, 5\ndrw v0, v0, 1\nld v2, k\nloop: jp loop');
  p.breakpoints.add(0x202); p.breakpoints.add(0x204);
  tick(1); assert.equal(p.machine.pc, 0x202);
  p.play(); tick(3); assert.equal(p.machine.pc, 0x204);
  p.play(); tick(5); assert.equal(p.playing, true);
  p.keys = 1; tick(3); p.keys = 0; tick(3);
  assert.equal(p.machine.pc, 0x206);
});
test('a call can be stepped over and left', () => {
  const { p } = player();
  p.pause(); p.step();
  p.stepOver(); assert.deepEqual([p.machine.pc, p.machine.v[1]], [0x204, 2]);
  p.stepBack(); p.stepBack(); assert.equal(p.machine.pc, 0x20c);
  p.play(); p.stepOut(); assert.equal(p.machine.pc, 0x204); assert.equal(p.playing, false);
  p.stepOver(); assert.equal(p.machine.pc, 0x206, 'elsewhere it is an ordinary step');
});
test('a problem in the program stops the player and is told', () => {
  const { p, tick } = player('add v0, 1\ndw 0x8008');
  tick(3);
  assert.equal(p.playing, false);
  assert.match(p.machine.problem, /8008/);
  assert.equal(p.machine.frame, 1);
});
test('a loaded moment can be gone back from', () => {
  const { p, tick } = player();
  tick(30); const kept = p.machine.save(), v0 = p.machine.v[0]; tick(30); const later = p.machine.v[0];
  p.load(kept); assert.equal(p.machine.v[0], v0);
  tick(5); assert.notEqual(later, p.machine.v[0]);
  p.frameBack(); assert.equal(p.machine.problem, '');
});

test('the keyboard: the left block by place, the arrows, and nothing twice', () => {
  assert.equal(keyFor('Digit1'), 0x1); assert.equal(keyFor('Digit4'), 0xc);
  assert.equal(keyFor('KeyQ'), 0x4); assert.equal(keyFor('KeyX'), 0x0); assert.equal(keyFor('KeyV'), 0xf);
  assert.deepEqual(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].map(keyFor), [5, 8, 7, 9, 6]);
  assert.equal(keyFor('KeyP'), undefined);
  assert.deepEqual([...new Set(KEYS.map(({ key }) => key))].length, 16);
  assert.deepEqual(KEYS.map(({ key }) => key), [1, 2, 3, 12, 4, 5, 6, 13, 7, 8, 9, 14, 10, 0, 11, 15]);
});

test('a list of the program around a place', () => {
  const m = machine('machine xochip\na: cls\nld i, long 0x1234\nagain: ld v0, 1\njp again', { machine: 'xochip' });
  const names = new Map([[0x200, 'a'], [0x206, 'again']]);
  const rows = listing(m, 0x206, 2, 3, names);
  assert.deepEqual(rows.map(({ at, text, name }) => [at, text, name]), [
    [0x200, 'CLS', 'a'], [0x202, 'LD I, LONG 0x1234', undefined], [0x206, 'LD V0, 1', 'again'], [0x208, 'JP again', undefined], [0x20a, 'DW 0x0000', undefined]]);
  assert.equal(listing(m, 0, 5, 2)[0].at, 0, 'it does not begin before the memory');
  assert.equal(listing(m, 0xfffe, 1, 9).at(-1).at, 0xfffe, 'or go on behind it');
  assert.deepEqual(rows[1].bytes, 'F000 1234');
});

test('source text in colours keeps every letter and is safe to show', () => {
  const plain = (html) => html.replace(/<[^>]*>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  const source = 'start: LD V0, 0x1F ; <b>&\n db "a;b", %##..##..\n x = V3 << 2\n\tpic .123';
  const html = colourise(source);
  assert.equal(plain(html), source);
  assert.ok(!html.includes('<b>'));
  assert.match(html, /<i class="place">start:<\/i>/);
  assert.match(html, /<i class="does">LD<\/i>/);
  assert.match(html, /<i class="number">0x1F<\/i>/);
  assert.match(html, /<i class="aside">; &lt;b&gt;&amp;<\/i>/);
  assert.match(html, /<i class="text">"a;b"<\/i>/);
  assert.match(html, /<i class="register">V0<\/i>/);
});

test('dots go on at once and fade away, and without fading the picture is exact', () => {
  const colours = [[0, 0, 0], [200, 100, 50], [0, 0, 255], [255, 255, 255]], shown = new Float32Array(2 * 3);
  fade(shown, Uint8Array.from([1, 0]), colours, 0.5);
  assert.deepEqual([...shown], [200, 100, 50, 0, 0, 0]);
  fade(shown, Uint8Array.from([0, 3]), colours, 0.5);
  assert.deepEqual([...shown], [100, 50, 25, 255, 255, 255]);
  fade(shown, Uint8Array.from([0, 0]), colours, 0);
  assert.deepEqual([...shown], [0, 0, 0, 0, 0, 0]);
});
test('the assembler tells which registers have a name', () => {
  assert.deepEqual([...assemble('x = V3\ny = x\nz = 4\nlist: cls\n.w = VA').registers], [[3, 'x'], [10, 'w']]);
});
