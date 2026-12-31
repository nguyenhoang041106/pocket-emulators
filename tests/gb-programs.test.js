import assert from 'node:assert/strict';
import test from 'node:test';
import { assemble } from '../src/gameboy/assembler.js';
import { saveBattery, loadBattery } from '../src/gameboy/cartridge/battery.js';
import { loadCartridge } from '../src/gameboy/cartridge/load.js';
import { GameBoy } from '../src/gameboy/gameboy.js';
import { CARTRIDGES } from '../src/gameboy/programs/index.js';
import { headerChecksum } from './helpers-cartridge.js';

const [{ source }] = CARTRIDGES, { rom, errors, names } = assemble(source);
const place = new Map([...names].map(([at, name]) => [name, at]));
const MAP = 0x9800, WORDS = 0x9c00, FLIES = 6, FLY = 8;
const MACHINES = [['the Color', true], ['the first machine', false]];

/** Firefly Meadow in a machine, with its variables by name. */
function playing({ color = true, battery = null } = {}) {
  const cartridge = loadCartridge(rom);
  if (battery) loadBattery(cartridge, battery, 0);
  const machine = new GameBoy(cartridge, { color }), { bus, cpu } = machine;
  const game = {
    machine, cartridge,
    get: (name, more = 0) => bus.peek(place.get(name) + more),
    set: (name, value, more = 0) => bus.write(place.get(name) + more, value),
    frames(count) {
      for (let i = 0; i < count; i++) {
        let steps = 0;
        const until = (isIn) => { while ((bus.ppu.line >= 144) !== isIn) { machine.step(); if (++steps > 300000) assert.fail('the picture is off'); } };
        until(false);
        until(true);
        assert.ok(!cpu.locked);
      }
    },
    hold(...buttons) { for (const button of ['left', 'right', 'up', 'down', 'start', 'a']) if (buttons.includes(button)) machine.press(button); else machine.release(button); },
    /** The letters in a row of a map, and the palettes of these tiles. */
    row: (map, row) => String.fromCharCode(...bus.vram.subarray(map - 0x8000 + row * 32, map - 0x8000 + row * 32 + 20)).trim(),
    words: (map, row) => game.row(map, row).replace(/[^A-Z\d ]/g, ' ').trim(), // without the stars
    palettes: (map, row) => [...bus.vram.subarray(0x2000 + map - 0x8000 + row * 32, 0x2000 + map - 0x8000 + row * 32 + 20)].join(''),
    fly(n) { const at = place.get('flies') + n * FLY, [x, y, , , , , state] = Array.from({ length: FLY }, (_, i) => bus.peek(at + i)); return { x, y, state }; },
    putFly(n, values) { values.forEach((value, i) => { if (value !== undefined) bus.write(place.get('flies') + n * FLY + i, value); }); },
    /** The objects as the picture reads them: { x, y, tile, flags }. */
    objects: () => Array.from({ length: 40 }, (_, n) => { const [y, x, tile, flags] = bus.oam.subarray(n * 4, n * 4 + 4); return { x: x - 8, y: y - 16, tile, flags }; }).filter(({ y }) => y > -16),
    begin() { game.frames(60); game.hold('start'); game.frames(3); game.hold(); game.frames(3); },
  };
  return game;
}
/** Everything dark and far away, and staying there for four seconds. */
const clear = (game) => { for (let n = 0; n < FLIES; n++) game.putFly(n, [140, 20, 0, 0, 0, 0, 0]); };

test('it is a whole cartridge that a real machine would take, apart from the missing logo', () => {
  assert.deepEqual(errors, []);
  assert.equal(rom[0x014d], headerChecksum(rom));
  const { header, warnings } = loadCartridge(rom);
  assert.deepEqual(warnings, []);
  assert.equal(header.title, 'FIREFLY MEADOW');
  assert.ok(header.color && !header.colorOnly);
  assert.equal(header.ramSize, 8192);
  assert.ok(rom.subarray(0x0104, 0x0134).every((byte) => byte === 0), "Nintendo's logo is not in it");
});
for (const [name, color] of MACHINES) {
  test(`title, game, end and the next game on ${name}`, () => {
    const game = playing({ color });
    game.frames(60);
    assert.equal(game.words(WORDS, 6), 'FIREFLY MEADOW');
    assert.equal(game.words(WORDS, 10), 'PRESS START');
    assert.equal(game.objects().length, FLIES, 'the jar comes later');
    game.hold('start');
    game.frames(5);
    assert.equal(game.row(MAP, 0), 'CAUGHT 00  TIME 60');
    assert.equal(game.objects().length, FLIES + 2);
    game.frames(300);
    assert.equal(game.row(MAP, 0), 'CAUGHT 00  TIME 55', 'START can stay pressed');
    const end = (score) => {
      clear(game); // nothing is caught by chance
      game.set('score', score);
      game.set('seconds', 0x11);
      game.frames(60 * 9);
      assert.equal(game.words(MAP, 0), `CAUGHT ${score.toString(16)}  TIME 02`);
      clear(game);
      game.frames(60 * 2 + 70);
    };
    end(0x27);
    assert.equal(game.words(WORDS, 6), 'TIME IS UP');
    assert.equal(game.words(WORDS, 8), 'CAUGHT 27');
    assert.equal(game.words(WORDS, 10), 'NEW BEST 27');
    assert.equal(game.objects().length, FLIES);
    game.frames(60);
    game.hold();
    game.frames(3);
    game.hold('start');
    game.frames(5);
    assert.equal(game.row(MAP, 0), 'CAUGHT 00  TIME 60');
    end(0x26);
    assert.equal(game.words(WORDS, 10), 'BEST 27', 'less is not better');
    assert.equal(game.words(WORDS, 8), 'CAUGHT 26');
  });
  test(`the whole meadow is on ${name}, on both maps`, () => {
    const game = playing({ color });
    game.begin();
    const rows = /^scene:([^]*?)^;/m.exec(source)[1].match(/"[^"]{20}"/g).map((row) => row.slice(1, -1));
    assert.equal(rows.length, 18);
    rows.forEach((row, y) => {
      assert.equal(game.row(MAP, y + 2), row.trim());
      if (y > 9 || y < 2) assert.equal(game.row(WORDS, y + 2), row.trim());
    });
    if (!color) return;
    assert.equal(game.palettes(WORDS, 6), '00033333330333333000', 'the words have a palette of their own');
    assert.equal(game.palettes(MAP, 0), '4'.repeat(20));
    assert.equal(game.palettes(MAP, 2 + 12), '1'.repeat(20));
    assert.equal(game.palettes(MAP, 2 + 14), '2'.repeat(20));
  });
}
test('the jar goes where the buttons say, and not out of the picture', () => {
  const game = playing();
  game.begin();
  const at = () => [game.get('jar_x'), game.get('jar_y')], [x, y] = at();
  game.hold('right', 'up');
  game.frames(20);
  assert.ok(Math.abs(at()[0] - x - 30) <= 2 && Math.abs(y - at()[1] - 30) <= 2, 'three dots in two frames');
  game.frames(150);
  assert.deepEqual(at(), [144, 0]);
  game.hold('left', 'down');
  game.frames(150);
  assert.deepEqual(at(), [0, 112]);
  assert.deepEqual(game.objects().slice(0, 2), [{ x: 0, y: 112, tile: 0, flags: 0 }, { x: 8, y: 112, tile: 0, flags: 0x20 }]);
});
test('only what glows is caught, and the golden one counts three times', () => {
  const game = playing();
  game.begin();
  clear(game);
  const x = game.get('jar_x') + 4, y = game.get('jar_y') + 4;
  game.putFly(1, [x, y, 0, 0, 200, 200, 0]);
  game.frames(3);
  assert.equal(game.get('score'), 0, 'it is dark');
  game.putFly(1, [x, y, 0, 0, 200, 200, 1]);
  game.frames(2);
  assert.deepEqual([game.get('score'), game.fly(1).state], [1, 2]);
  game.frames(1);
  assert.equal(game.objects()[0].tile, 2, 'there is light in the jar');
  game.frames(17);
  assert.equal(game.get('score'), 1, 'once');
  game.frames(4);
  assert.equal(game.fly(1).state, 0, 'and it comes again, dark');
  clear(game);
  game.putFly(0, [x, y, 0, 0, 200, 200, 1]);
  game.frames(2);
  assert.equal(game.get('score'), 4);
  game.set('score', 0x09);
  game.putFly(1, [x, y, 0, 0, 200, 200, 1]);
  game.frames(3);
  assert.equal(game.row(MAP, 0).slice(0, 9), 'CAUGHT 10');
  game.set('score', 0x98);
  game.putFly(0, [x, y, 0, 0, 200, 200, 1]);
  game.frames(2);
  assert.equal(game.get('score'), 0x99, 'there is no room for more');
});
test('how near the jar has to be', () => {
  const game = playing();
  game.begin();
  for (const [dx, dy, isCaught] of [[-2, 4, true], [-3, 4, false], [10, 4, true], [11, 4, false], [4, -2, true], [4, -3, false], [4, 10, true], [4, 11, false]]) {
    clear(game);
    game.set('score', 0);
    game.putFly(2, [game.get('jar_x') + dx, game.get('jar_y') + dy, 0, 0, 200, 200, 1]);
    game.frames(2);
    assert.equal(game.get('score') === 1, isCaught, `${dx} ${dy}`);
  }
});
test('the fireflies stay in the picture, move, and go from dark to glowing and back', () => {
  const game = playing();
  game.begin();
  const seen = Array.from({ length: FLIES }, () => ({ states: new Set(), xs: new Set(), ys: new Set() }));
  for (let i = 0; i < 700; i++) {
    game.frames(1);
    for (let n = 0; n < FLIES; n++) {
      const { x, y, state } = game.fly(n);
      assert.ok(x >= 2 && x < 152 && y >= 2 && y < 116, `${n}: ${x} ${y}`);
      seen[n].states.add(state); seen[n].xs.add(x); seen[n].ys.add(y);
    }
  }
  for (const { states, xs, ys } of seen) assert.ok(states.has(0) && states.has(1) && xs.size > 15 && ys.size > 15);
});
test('the best result is still there after the machine was off, and nonsense is not believed', () => {
  const game = playing();
  game.begin();
  game.set('score', 0x31);
  game.set('seconds', 0x01);
  game.frames(130);
  assert.equal(game.get('best'), 0x31);
  const battery = saveBattery(game.cartridge, 0);
  const next = playing({ battery });
  next.begin();
  assert.equal(next.get('best'), 0x31);
  battery[0] = 0x99;
  const other = playing({ battery });
  other.begin();
  assert.equal(other.get('best'), 0);
});
test('a test player that hunts what glows gets a good result, and no two games are the same', () => {
  const results = [60, 77].map((wait) => {
    const game = playing();
    game.frames(wait);
    game.hold('start');
    game.frames(4);
    const first = JSON.stringify(Array.from({ length: FLIES }, (_, n) => game.fly(n)));
    for (let i = 0; i < 900; i++) {
      const x = game.get('jar_x'), y = game.get('jar_y');
      const far = (fly) => Math.abs(fly.x - 4 - x) + Math.abs(fly.y - 4 - y);
      const aim = Array.from({ length: FLIES }, (_, n) => game.fly(n)).filter(({ state }) => state === 1).sort((a, b) => far(a) - far(b))[0];
      if (aim) game.hold(aim.x - 4 < x - 1 && 'left', aim.x - 4 > x + 1 && 'right', aim.y - 4 < y - 1 && 'up', aim.y - 4 > y + 1 && 'down'); else game.hold();
      game.frames(1);
    }
    const score = game.get('score');
    assert.ok(score > 0x10 && score < 0x50, `${score.toString(16)} in fifteen seconds`);
    return first;
  });
  assert.notEqual(results[0], results[1]);
});
test('it plays its melody, note by note', () => {
  const pitches = Object.fromEntries([...source.matchAll(/^(\w+) = (\d{4})\b/gm)].map(([, name, value]) => [name, Number(value)]));
  for (const [name, half] of Object.entries({ D4: -7, E4: -5, G4: -2, A4: 0, B4: 2, D5: 5, E5: 7, G5: 10, A5: 12 })) {
    assert.ok(Math.abs(131072 / (2048 - pitches[name]) / (440 * 2 ** (half / 12)) - 1) < 0.004, name);
  }
  const game = playing(), { bus } = game.machine, heard = [], write = bus.write.bind(bus);
  let low = 0;
  bus.write = (at, value) => { if (at === 0xff18) low = value; if (at === 0xff19) heard.push((value & 7) << 8 | low); write(at, value); };
  game.frames(12 * 66);
  const notes = [...source.matchAll(/^(?:melody:)?\s+dw\s+([A-G]\d.*)$/gm)].flatMap(([, list]) => list.split(',').map((one) => one.trim()));
  assert.equal(notes.length, 64);
  const wanted = notes.filter((name) => name !== '0').map((name) => pitches[name]);
  assert.deepEqual(heard.slice(0, wanted.length + 1), [...wanted, wanted[0]]);
});
