// Lets our Game Boy Color and Gambatte play the same made-up programs, which
// write random values to all registers of the sound at random times, and
// compares what is heard in both ears.
//
// The two do not make the same samples: Gambatte filters them in its own way,
// its sound comes a little later, and an even level fades at another pace. So
// both are filtered alike first (tones from about 100 to 4000 Hz are left), and
// moved over each other. What is printed is how much of ours is left when
// Gambatte's is taken away, as a part of the whole, for each program.
//
// CHANNELS=1 takes only the second channel, KINDS=slides,ears,lengths,volumes,disturb
// says what else the programs do (disturb: a volume is written while the channel plays),
// SHOW=9 prints more of the worst programs, WORDS=1 prints what they do, and
// MODEL=first takes the first Game Boy.
//
// What is left when nothing is wrong: a few programs in which the two have come
// apart by one step, because Gambatte lets the noise and the channels that are
// off go on by themselves. From there on they play the same, at another moment.
//
// Needs Linux with gcc and the package libretro-gambatte:
//   gcc -O2 -o /tmp/gambatte-run tools/compare/gambatte-run.c -ldl
//   node tools/compare/color-sound.mjs /tmp/gambatte-run [programs] [first]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GameBoy } from '../../src/gameboy/gameboy.js';
import { loadCartridge } from '../../src/gameboy/cartridge/load.js';
import { makeRom } from '../../tests/helpers-cartridge.js';
import { chance, hex, random, seed } from './shared.mjs';

const [program, count = 100, first = 1] = process.argv.slice(2);
if (!program) throw new Error('usage: node tools/compare/color-sound.mjs /tmp/gambatte-run [programs] [first]');
const isColor = process.env.MODEL !== 'first';
const FRAMES = 90, WAIT = 0x0800, ALLOWED = 0.02;
const pick = (list) => list[random(list.length)];
const CHANNELS = process.env.CHANNELS?.split(',').map(Number) ?? [0, 1, 2, 3];
const VOLUMES = [0x12, 0x17, 0x1a, 0x21];
const has = (kind) => (process.env.KINDS ?? 'slides,ears').split(',').includes(kind);

function makeProgram() {
  const ready = new Set(), words = [], code = [0xf3, 0x31, 0xfe, 0xff];
  const write = (register, value) => { words.push(`${hex(register)}=${hex(value)}`); code.push(0x3e, value, 0xe0, register); };
  write(0x26, 0); write(0x26, 0x80); write(0x24, 0x77); write(0x25, 0xff);
  for (let i = 0; i < 16; i++) write(0x30 + i, random(256));
  for (let turn = 0; turn < 40; turn++) {
    const channel = pick(CHANNELS), base = 0x10 + channel * 5, isFirst = !ready.has(channel);
    ready.add(channel);
    if (channel === 0) write(0x10, has('slides') ? random(128) : 0);
    if (channel === 2) { write(0x1a, chance(12) ? 0 : 0x80); write(0x1c, random(4) << 5); }
    else if (has('volumes') || isFirst) { if (!has('disturb')) write(VOLUMES[channel], 0); write(VOLUMES[channel], pick([0xf0, 0xf1, 0x0a, 0x71, 0x82, 0xa3, random(256)])); }
    write(base + 1, pick([0x80, 0x00, 0xc0, random(256)]));
    write(base + 3, channel === 3 ? (isFirst && !has('volumes') ? 0 : pick([random(256), random(8), 0x10 | random(16)])) : random(256));
    write(base + 4, (channel !== 3 || has('volumes') || isFirst ? 0x80 : 0) | (has('lengths') && chance(4) ? 0x40 : 0) | (channel === 3 ? 0 : random(8)));
    if (has('ears') && chance(4)) write(0x25, random(256));
    if (has('ears') && chance(6)) write(0x24, random(256));
    const n = 1 + random(chance(3) ? 250 : 40);
    words.push(`wait ${n}`);
    code.push(0x06, n, 0xcd, WAIT & 0xff, WAIT >> 8);
    if (has('disturb') && chance(6) && channel !== 2) write(VOLUMES[channel], 0x10 | random(256));
  }
  code.push(0x18, 0xfe);
  const wait = [0x0e, 0x35, 0x0d, 0x20, 0xfd, 0x05, 0x20, 0xf8, 0xc9]; // b times about 220 cycles
  return { rom: makeRom({ type: 0, banks: 2, ramCode: 0, bytes: { 0x0143: isColor ? 0x80 : 0, 0x0100: [0x00, 0xc3, 0x50, 0x01], 0x0150: code, [WAIT]: wait } }), words };
}

// How much of an even level is left after each sample, in ours (see mixer.js) and in Gambatte's
const OURS = 0.999958 ** 64, THEIRS = 0.999958 ** (64 * Number(process.env.PACE ?? 0.425));

/** Ours as it would be if an even level faded as slowly as in Gambatte. */
function fadeAsTheirs(samples) {
  let own = 0, other = 0;
  return samples.map((sample) => {
    const whole = sample + own, out = whole - other;
    own = whole - sample * OURS;
    other = whole - out * THEIRS;
    return out;
  });
}

/** Leaves the tones from about 100 to 4000 Hz, of 65536 samples in a second. */
function filter(samples) {
  let out = samples;
  for (let turn = 0; turn < 3; turn++) { // an average over 9 samples, three times
    const next = new Float64Array(out.length);
    let sum = 0;
    for (let i = 0; i < out.length; i++) { sum += out[i] - (i >= 9 ? out[i - 9] : 0); next[i] = sum / 9; }
    out = next;
  }
  let low = 0;
  return out.map((value) => { low += (value - low) * 0.01; return value - low; });
}

const ear = (pairs, which) => Float64Array.from({ length: pairs.length >> 1 }, (_, i) => pairs[i * 2 + which]);
const twice = (samples) => Float64Array.from({ length: samples.length * 2 }, (_, i) => (i & 1 ? (samples[i >> 1] + (samples[(i >> 1) + 1] ?? 0)) / 2 : samples[i >> 1]));

/** How much is left of `ours` when `theirs`, moved and made louder or softer, is taken away. */
function rest(ours, theirs, move, from = 4000) {
  let both = 0, own = 0, other = 0;
  const whole = Math.floor(move), part = move - whole;
  for (let i = from; i < ours.length - 100; i++) {
    const b = theirs[i + whole] * (1 - part) + theirs[i + whole + 1] * part;
    both += ours[i] * b; own += ours[i] * ours[i]; other += b * b;
  }
  return own && other ? { rest: 1 - (both * both) / (own * other), gain: both / other } : { rest: own || other ? 1 : 0, gain: 0 };
}

/**
 * After a start the third channel plays on what it played last until its next
 * step. Gambatte plays the first half of the byte that this came from instead,
 * and here ours does so too, as everything else could not be compared.
 */
function startLikeGambatte(wave) {
  const { start } = wave;
  let hasPlayed = false;
  wave.start = () => {
    const last = hasPlayed ? wave.r[0x30 + (wave.place >> 1)] : 0;
    start.call(wave);
    wave.step = last >> 4;
    hasPlayed = true;
  };
}

/**
 * While one of the first two channels is off, its wave stands still. In Gambatte
 * it goes on unheard, which cannot be told by ear, but would make everything
 * after it differ. So here ours goes on as well.
 */
function goOnLikeGambatte(sound) {
  const tick = sound.tick.bind(sound), squares = [sound.square1, sound.square2], started = new Set();
  squares.forEach((square, i) => {
    const { start } = square;
    square.start = (wasOn) => { started.add(i); start.call(square, wasOn); };
  });
  sound.tick = (counter, dots) => {
    if (!(sound.r[0x26] & 0x80)) started.clear();
    squares.forEach((square, i) => {
      if (started.has(i) && !sound.isPlaying(i)) square.run(dots);
    });
    tick(counter, dots);
  };
}

const folder = mkdtempSync(join(tmpdir(), 'made-up-games-'));
const results = [];
try {
  for (let number = Number(first); number < Number(first) + Number(count); number++) {
    seed(number);
    const { rom, words } = makeProgram();
    const file = join(folder, 'game.gb'), heard = join(folder, 'sound');
    writeFileSync(file, rom);
    const { status, stderr } = spawnSync(program, [isColor ? 'GBC' : 'GB', FRAMES, file], { env: { ...process.env, SOUND: heard }, maxBuffer: 2 ** 30 });
    if (status !== 0) throw new Error(`Gambatte ended with ${status}: ${stderr}`);
    const bytes = readFileSync(heard), theirs = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    const gameboy = new GameBoy(loadCartridge(rom), { color: isColor }), ours = [];
    startLikeGambatte(gameboy.bus.sound.wave);
    goOnLikeGambatte(gameboy.bus.sound);
    for (let i = 0; i < FRAMES; i++) { for (let dots = 0; dots < 70224;) dots += gameboy.step() * 4; for (const one of gameboy.bus.sound.take()) ours.push(one); }
    let worst = 0;
    const found = [0, 1].map((which) => {
      const a = filter(fadeAsTheirs(ear(ours, which))), b = filter(twice(ear(theirs, which)));
      let best = { rest: 2 };
      for (let move = 0; move <= 60; move += 0.25) { const one = rest(a, b, move); if (one.rest < best.rest) best = { ...one, move }; }
      worst = Math.max(worst, best.rest);
      return best;
    });
    results.push({ number, worst, found, words });
  }
} finally {
  rmSync(folder, { recursive: true });
}
results.sort((a, b) => b.worst - a.worst);
const different = results.filter(({ worst }) => worst > ALLOWED);
console.log(`${results.length} programs of ${(FRAMES / 59.73).toFixed(1)} seconds, with more than ${ALLOWED * 100} % left: ${different.length}; in the middle ${(results[results.length >> 1].worst * 100).toFixed(3)} %`);
for (const { number, worst, found, words } of results.slice(0, Number(process.env.SHOW ?? 4))) {
  console.log(`  program ${number}: ${(worst * 100).toFixed(2)} % left, moved ${found.map(({ move }) => move).join(' and ')}, gain ${found.map(({ gain }) => (gain * 32768).toFixed(1)).join(' and ')}`);
  if (process.env.WORDS) console.log(`    ${words.slice(20).join('; ')}`);
}
process.exitCode = different.length ? 1 : 0;
