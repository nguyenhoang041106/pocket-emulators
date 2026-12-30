import assert from 'node:assert/strict';
import test from 'node:test';
import { buttonFor, BUTTONS, pressed } from '../src/app/buttons.js';
import { GamePlayer } from '../src/app/gameplayer.js';
import { createKeeper } from '../src/app/keeper.js';
import { cleanGameSettings, coloursFor, lightTable, paint, SHADES, TONES } from '../src/app/lcd.js';
import { Resampler } from '../src/app/resampler.js';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { makeCartridge } from './helpers-cartridge.js';

// The buttons

test('each button of the Game Boy has a key', () => {
  assert.deepEqual(BUTTONS.map(({ button }) => button).sort(), ['a', 'b', 'down', 'left', 'right', 'select', 'start', 'up']);
  assert.deepEqual(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyX', 'KeyZ', 'Enter', 'Space'].map(buttonFor),
    ['up', 'down', 'left', 'right', 'a', 'b', 'start', 'select']);
  for (const code of ['KeyP', 'KeyG', 'KeyM', 'KeyK', 'KeyL', 'Backspace']) assert.equal(buttonFor(code), undefined, code);
});
test('of two opposite directions the later one counts, as nobody can press both', () => {
  const at = (...held) => [...pressed(held)].sort();
  assert.deepEqual(at('left', 'right'), ['right']);
  assert.deepEqual(at('right', 'left'), ['left']);
  assert.deepEqual(at('left'), ['left']);
  assert.deepEqual(at('up', 'a', 'down', 'left'), ['a', 'down', 'left']);
  assert.deepEqual(at('left', 'right', 'right'), ['right']);
  assert.deepEqual(at(), []);
});

// The pace

const LOOP = { 0x0100: [0x18, 0xfe] }; // for ever
/** A player whose clock goes on by `cost` milliseconds with every look at it. */
function playing({ bytes = LOOP, cost = 0, color = false } = {}) {
  let now = 0;
  const heard = [], gameboy = new GameBoy(makeCartridge({ bytes }), { color });
  const player = new GamePlayer(gameboy, { heard: (machine, fast) => heard.push(fast), clock: () => { now += cost; return now; } });
  return { player, gameboy, heard, tick: (count, ms = 1000 / 60) => { for (let i = 0; i < count; i++) player.tick(ms); } };
}
const seconds = ({ gameboy }) => gameboy.bus.cycles / (1024 * 1024);

test('a game runs as fast as the clock on the wall, however often the page asks', () => {
  for (const rate of [60, 144, 30]) {
    const p = playing();
    p.tick(rate, 1000 / rate);
    assert.ok(Math.abs(seconds(p) - 1) < 0.001, `${rate}: ${seconds(p)}`);
    assert.equal(p.heard.length, rate);
  }
});
test('at double speed it does twice as much in the same time', () => {
  const p = playing({ color: true, bytes: { 0x0100: [0x3e, 0x01, 0xe0, 0x4d, 0x10, 0x00, 0x18, 0xfe] } });
  p.tick(30);
  assert.equal(p.gameboy.bus.doubleSpeed, true);
  const before = seconds(p);
  p.tick(60);
  assert.ok(Math.abs(seconds(p) - before - 2) < 0.001);
});
test('after a long stop of the page it goes on from where it was', () => {
  const p = playing();
  p.tick(1, 60000);
  assert.ok(seconds(p) < 0.11);
});
test('a paused game stands still', () => {
  const p = playing();
  p.player.pause(); p.tick(10);
  assert.equal(seconds(p), 0);
  p.player.play(); p.tick(6);
  assert.ok(seconds(p) > 0.09);
});
test('fast is eight times as fast, and says so to whoever listens', () => {
  const p = playing();
  p.player.fast = true; p.tick(6);
  assert.ok(Math.abs(seconds(p) - 0.8) < 0.01, `${seconds(p)}`);
  assert.deepEqual(new Set(p.heard), new Set([true]));
});
test('a slow computer gets a slower game and not a stuck page, and nothing is made up for later', () => {
  const p = playing({ cost: 3 }); // milliseconds for each piece of work
  p.player.fast = true; p.tick(1, 100);
  const once = seconds(p);
  assert.ok(once > 0 && once < 0.05, `${once}`);
  p.player.fast = false; p.tick(1, 0);
  assert.equal(seconds(p), once);
});
test('a game that runs into a byte that is no instruction stops and tells which', () => {
  const p = playing({ bytes: { 0x0100: [0x00, 0xd3] } });
  p.tick(3);
  assert.equal(p.player.playing, false);
  assert.match(p.player.problem, /D3.*0101/);
  assert.equal(playing().player.problem, '');
});
test('it also tells the right place high up in the memory', () => {
  const p = playing({ bytes: { 0x0100: [0x3e, 0xd3, 0xea, 0x10, 0xc0, 0xc3, 0x10, 0xc0] } });
  p.tick(3);
  assert.match(p.player.problem, /D3 at C010/);
});
test('the player hands the buttons to the machine', () => {
  const { player, gameboy } = playing();
  player.hold(new Set(['a', 'left']));
  assert.deepEqual(gameboy.bus.buttons.held, { 0x10: 0x02, 0x20: 0x01 });
  player.hold(new Set(['left', 'start']));
  assert.deepEqual(gameboy.bus.buttons.held, { 0x10: 0x02, 0x20: 0x08 });
  player.hold(new Set());
  assert.deepEqual(gameboy.bus.buttons.held, { 0x10: 0, 0x20: 0 });
});

// What the cartridge keeps

test('what the game writes is kept a second after it stops writing, or after five', () => {
  const cartridge = { unsaved: false }, kept = [];
  let now = 0;
  const keeper = createKeeper(cartridge, () => kept.push(now));
  const go = (ms, writes = false) => { for (const end = now + ms; now < end;) { now += 50; if (writes) cartridge.unsaved = true; keeper.look(now); } };
  go(3000); assert.deepEqual(kept, []);
  go(500, true); assert.deepEqual(kept, []);
  go(2000); assert.deepEqual(kept, [4500]);
  go(12000, true); assert.equal(kept.length, 3, 'it does not wait for ever');
  keeper.now(); assert.equal(kept.length, 4);
  keeper.now(); assert.equal(kept.length, 4, 'nothing new');
  cartridge.unsaved = true;
  keeper.now(); keeper.now(); assert.equal(kept.length, 5, 'also if it was written since the last look');
});

// The picture

test('the first Game Boy has four shades from light to dark, and may have others for sprites', () => {
  const brightness = ([red, green, blue]) => red + green + blue;
  for (const [name, layers] of Object.entries(SHADES)) {
    const table = coloursFor({ isColor: false, shades: name });
    assert.equal(table.length, 12);
    assert.ok(layers.length === 1 || layers.length === 3, name);
    const written = lightTable(table).map((parts) => `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`);
    assert.deepEqual(written, (layers.length === 3 ? layers : [layers[0], layers[0], layers[0]]).flat(), name);
    assert.ok(written.every((colour) => colour.length === 7), name);
    for (let layer = 0; layer < 3; layer++) for (let shade = 1; shade < 4; shade++) {
      const [lighter, darker] = [shade - 1, shade].map((one) => brightness(lightTable(table)[layer * 4 + one]));
      assert.ok(darker < lighter, `${name} ${layer} ${shade}`);
    }
  }
});
test('the Color has 32768 colours, plain or as soft as on its own screen', () => {
  const at = (tone, colour) => lightTable(coloursFor({ isColor: true, tone }))[colour];
  assert.deepEqual(Object.keys(TONES), ['Bright', 'Soft']);
  assert.deepEqual(at('Bright', 0x7fff), [255, 255, 255]);
  assert.deepEqual(at('Bright', 0x001f), [255, 0, 0]);
  assert.deepEqual(at('Bright', 0x03e0), [0, 255, 0]);
  assert.deepEqual(at('Bright', 0x7c00), [0, 0, 255]);
  assert.deepEqual(at('Bright', 0x0010), [132, 0, 0]);
  assert.deepEqual(at('Soft', 0), [0, 0, 0]);
  const [red, green, blue] = at('Soft', 0x001f);
  assert.ok(red < 255 && red > 180 && green > 0 && blue > 0 && green < 80, `${[red, green, blue]}`);
  const white = at('Soft', 0x7fff);
  assert.ok(Math.min(...white) >= 235 && Math.max(...white) - Math.min(...white) <= 6, `${white}`);
});
test('the picture is painted dot by dot, with full opacity', () => {
  const table = coloursFor({ isColor: true, tone: 'Bright' }), pixels = new Uint8ClampedArray(12);
  paint(Uint16Array.of(0x001f, 0x7fff, 0), table, pixels);
  assert.deepEqual([...pixels], [255, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255]);
});
test('the settings of a game are checked, and only a game for both machines has a choice', () => {
  const both = { color: true, colorOnly: false }, usual = { model: 'color', shades: 'Grass', tone: 'Bright' };
  assert.deepEqual(cleanGameSettings(null, both), usual);
  assert.deepEqual(cleanGameSettings({ model: 'first', shades: 'Grey', tone: 'Soft', other: 1 }, both), { model: 'first', shades: 'Grey', tone: 'Soft' });
  assert.deepEqual(cleanGameSettings({ model: 'toString', shades: 'toString', tone: 7 }, both), usual);
  assert.equal(cleanGameSettings({ model: 'first' }, { color: true, colorOnly: true }).model, 'color');
  assert.equal(cleanGameSettings({ model: 'color' }, { color: false, colorOnly: false }).model, 'first');
});

// The sound

const FROM = 65536;
const tone = (pitch, rate, count, loud = 0.5) => Float64Array.from({ length: count }, (_, i) => loud * Math.sin(2 * Math.PI * pitch * i / rate));
const pairs = (left, right = left) => Float32Array.from({ length: left.length * 2 }, (_, i) => (i & 1 ? right : left)[i >> 1]);
/** How loud `pitch` is in it, and how loud everything else is. */
function measure(samples, pitch, rate) {
  let sine = 0, cosine = 0, all = 0;
  samples.forEach((one, i) => { const angle = 2 * Math.PI * pitch * i / rate; sine += one * Math.sin(angle); cosine += one * Math.cos(angle); all += one * one; });
  const own = 2 * Math.hypot(sine, cosine) / samples.length;
  return { own, rest: Math.sqrt(Math.max(0, 2 * all / samples.length - own * own)) };
}

test('the sound is changed to the rate of the browser without a trace', () => {
  for (const rate of [44100, 48000, 96000]) {
    for (const pitch of [100, 1000, 8000]) {
      const [left] = new Resampler(FROM, rate).push(pairs(tone(pitch, FROM, FROM)));
      assert.ok(Math.abs(left.length - rate) < 40, `${rate}: ${left.length}`);
      const steady = left.slice(200, 200 + rate / 2), { own, rest } = measure(steady, pitch, rate);
      assert.ok(Math.abs(own - 0.5) < 0.01, `${rate} ${pitch}: ${own}`);
      assert.ok(rest < 0.0015, `${rate} ${pitch}: ${rest}`);
    }
  }
});
test('tones that are too high for the browser are left out, and do not come back as others', () => {
  const [left] = new Resampler(FROM, 44100).push(pairs(tone(30000, FROM, FROM)));
  assert.ok(Math.max(...left.slice(200, 40000)) < 0.002);
});
test('a browser with a higher rate gets nothing that was not there', () => {
  const [left] = new Resampler(FROM, 192000).push(pairs(tone(25000, FROM, FROM)));
  const { own, rest } = measure(left.slice(600, 600 + 96000), 25000, 192000);
  assert.ok(own > 0.45 && rest < 0.02, `${own} ${rest}`);
});
test('it does not matter in which pieces the sound comes', () => {
  const all = pairs(tone(440, FROM, 6000), tone(550, FROM, 6000));
  const whole = new Resampler(FROM, 48000).push(all), one = new Resampler(FROM, 48000), left = [], right = [];
  for (let at = 0; at < all.length;) { const end = at + 2 * (at % 7 ? 1097 : 1); const [a, b] = one.push(all.slice(at, end)); left.push(...a); right.push(...b); at = end; }
  for (const [ear, wanted] of [[left, whole[0]], [right, whole[1]]]) {
    assert.equal(ear.length, wanted.length);
    assert.ok(ear.every((one, i) => Math.abs(one - wanted[i]) < 1e-6));
  }
  assert.ok(measure(whole[1].slice(200), 550, 48000).own > 0.45, 'the right ear hears its own');
});
test('it can be stretched a little, to stay as far ahead as wanted', () => {
  const made = (pace) => new Resampler(FROM, 48000).push(pairs(tone(440, FROM, FROM)), pace)[0].length;
  assert.ok(Math.abs(made(1.005) - 48000 / 1.005) < 40);
  assert.ok(Math.abs(made(0.995) - 48000 / 0.995) < 40);
});
