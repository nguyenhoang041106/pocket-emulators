import assert from 'node:assert/strict';
import test from 'node:test';
import { Voice } from '../src/chip8/voice.js';
import { machineWith } from './helpers.js';

const playing = (change = {}) => Object.assign(machineWith([0x1200], { machine: 'xochip' }), { sound: 200 }, change);
const frames = (voice, machine, count) => { const out = []; for (let i = 0; i < count; i++) out.push(...voice.frame(machine)); return out; };
const rises = (samples) => samples.filter((s, i) => i && s > 0 && samples[i - 1] <= 0).length;

test('nothing is heard while the sound timer is at zero', () => {
  const samples = new Voice(48000).frame(playing({ sound: 0 }));
  assert.equal(samples.length, 800);
  assert.ok(samples.every((s) => s === 0));
});
test('the usual tone has 500 waves a second, and pitch 112 twice as many', () => {
  assert.ok(Math.abs(rises(frames(new Voice(48000), playing(), 60)) - 500) <= 2);
  assert.ok(Math.abs(rises(frames(new Voice(48000), playing({ pitch: 112 }), 60)) - 1000) <= 2);
  assert.ok(Math.abs(rises(frames(new Voice(48000), playing({ pitch: 16 }), 60)) - 250) <= 2);
});
test('a pattern of its own is played bit by bit, highest first', () => {
  const machine = playing({ pattern: Uint8Array.from([0b10110000, ...new Array(15).fill(0)]) });
  const samples = frames(new Voice(48000), machine, 3);
  const bit = (n) => samples[1536 + n * 12 + 6]; // the second time round, when the sound has faded in
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => Math.sign(bit(n) - bit(50))), [1, 0, 1, 1, 0, 0]);
});
test('all sixteen bytes of a pattern are heard, in their order', () => {
  const machine = playing({ pattern: Uint8Array.from({ length: 16 }, (_, i) => (i % 3 ? 0 : 0xff)) });
  const samples = frames(new Voice(48000), machine, 4);
  const byte = (n) => samples[1536 + n * 96 + 48]; // the second time round
  assert.deepEqual(Array.from({ length: 16 }, (_, n) => byte(n) > 0), Array.from({ length: 16 }, (_, n) => n % 3 === 0));
});
test('no sample is louder than it should be, and the sound begins and ends without a jump', () => {
  const voice = new Voice(48000), machine = playing({ pattern: new Uint8Array(16).fill(0xff) });
  const start = frames(voice, machine, 2);
  machine.sound = 0;
  const all = [...start, ...frames(voice, machine, 2)];
  assert.ok(Math.max(...all.map(Math.abs)) <= 1);
  assert.ok(Math.max(...start) > 0.5);
  assert.ok(Math.max(...all.slice(1).map((s, i) => Math.abs(s - all[i]))) < 0.05);
  assert.equal(all.at(-1), 0);
});
test('every sound begins at the start of the pattern', () => {
  const machine = playing({ pattern: Uint8Array.from({ length: 16 }, (_, i) => i * 37) }), voice = new Voice(48000);
  const first = [...voice.frame(machine)];
  frames(voice, machine, 1);
  frames(voice, { ...machine, sounds: false }, 1);
  assert.deepEqual([...voice.frame(machine)], first);
});
