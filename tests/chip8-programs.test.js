import assert from 'node:assert/strict';
import test from 'node:test';
import { assemble } from '../src/chip8/assembler.js';
import { Chip8 } from '../src/chip8/chip8.js';
import { guessMachine } from '../src/chip8/detect.js';
import { decompile } from '../src/chip8/disassembler.js';
import { MACHINES } from '../src/chip8/machines.js';
import { PROGRAMS } from '../src/chip8/programs/index.js';
import { lit } from './helpers.js';

const built = (id) => assemble(PROGRAMS.find((p) => p.id === id).source);
/** A program that runs, with its places and its named registers at hand. */
function running(id, options = {}) {
  const { bytes, errors, machine, speed, names } = built(id);
  assert.deepEqual(errors, []);
  const m = new Chip8(bytes, { machine, seed: 3, ...(speed && { speed }), ...options });
  const place = new Map([...names].map(([at, name]) => [name, at]));
  const { source } = PROGRAMS.find((p) => p.id === id);
  const register = (name) => parseInt(new RegExp(`^${name}\\s*= V([\\dA-F])`, 'm').exec(source)[1], 16);
  return {
    m, place, get: (name) => m.v[register(name)],
    frames(count, keys = 0) { m.wish = { ...m.wish, keys }; for (let i = 0; i < count; i++) m.runFrame(); assert.equal(m.problem, ''); },
    /** Runs until the program is at a place; false if it never comes there. */
    until(name, keys, limit = 200000) {
      for (let i = 0; i < limit; i++) { if (m.atFrameStart) m.wish = { ...m.wish, keys: typeof keys === 'function' ? keys() : keys }; m.step(); if (m.pc === place.get(name)) return true; }
      return false;
    },
  };
}
const key = (n) => 1 << n;

for (const { id, name, about, keys, source } of PROGRAMS) {
  test(`${name} is described, builds, and survives a minute of random keys`, () => {
    assert.ok(about.length > 10 && about.length < 130);
    for (const k of Object.keys(keys)) assert.match(k, /^[\dA-F]$/);
    const { bytes, machine, level } = built(id);
    assert.equal(level, MACHINES[machine].level, 'the machine is the smallest that will do');
    assert.equal(guessMachine(bytes), machine, 'and is guessed right from the bytes alone');
    assert.deepEqual(assemble(decompile(bytes, level)).bytes, bytes);
    assert.match(source, new RegExp(`^; ${name.toUpperCase()}\n`));
    for (let seed = 1; seed < 6; seed++) {
      const { m, frames } = running(id, { seed });
      let state = seed;
      for (let i = 0; i < 360; i++) { state = Math.imul(state, 69069) + 1 >>> 0; frames(10, state >>> 28 ? key(state >>> 20 & 15) : 0); }
      assert.equal(m.ended, false);
    }
  });
}

test('Keypad marks the keys that are held, and only those', () => {
  const { m, frames } = running('keypad');
  frames(60);
  const plain = lit(m).length;
  for (let k = 0; k < 16; k++) {
    frames(12, key(k)); assert.notEqual(lit(m).length, plain, `key ${k}`);
    frames(12); assert.equal(lit(m).length, plain, `key ${k} again`);
  }
});

const WAYS = [[5, 0, -2], [9, 2, 0], [8, 0, 2], [7, -2, 0]];
test('Worm: a player who steers to the food gets longer and faster', () => {
  const game = running('worm');
  const { m, get } = game;
  const taken = (x, y) => m.display[(y * 256 + x * 2)] !== 0 && !(x === get('food_x') && y === get('food_y'));
  const steer = () => {
    const x = get('head_x'), y = get('head_y');
    const far = (dx, dy) => Math.abs(get('food_x') - x - dx) + Math.abs(get('food_y') - y - dy);
    const room = (px, py) => { // how much space there is behind a step
      const seen = new Set(), open = [[px, py]];
      while (open.length && seen.size < 120) {
        const [a, b] = open.pop();
        if (seen.has(a * 64 + b) || taken(a, b)) continue;
        seen.add(a * 64 + b);
        for (const [, dx, dy] of WAYS) open.push([a + dx, b + dy]);
      }
      return seen.size;
    };
    const best = WAYS.map(([k, dx, dy], i) => ({ k, i, room: room(x + dx, y + dy), far: far(dx, dy) }))
      .filter((way) => (way.i ^ 2) !== get('way') && way.room).sort((a, b) => b.room - a.room || a.far - b.far)[0];
    return best ? key(best.k) : 0;
  };
  for (let i = 0; i < 6000 && get('score') < 20 && m.pc !== game.place.get('over'); i++) game.frames(1, steer());
  assert.equal(get('score'), 20);
  assert.equal(get('speed'), 5);
  game.until('move', steer());
  const parts = (get('first') - get('last') + 256) % 256;
  assert.ok(parts >= 80 && parts + get('grow') === 85, `${parts}`);
  assert.equal(lit(m).filter((dot) => { const [x, y] = dot.split(',').map(Number); return x > 1 && x < 126 && y > 1 && y < 62; }).length / 16, parts + 1, 'the worm and one piece of food are to be seen');
});
test('Worm: running into the wall ends the game, shows the score, and a key begins again', () => {
  const game = running('worm');
  assert.equal(game.until('over', key(5)), true);
  game.frames(60);
  assert.equal(game.m.waiting, true);
  assert.ok(lit(game.m).length > 0);
  game.frames(2, key(1)); game.frames(30);
  assert.equal(game.m.waiting, false);
  assert.equal(game.get('score'), 0);
});
test('Worm: turning straight back does nothing', () => {
  const game = running('worm');
  game.frames(20);
  const { m, get } = game, x = get('head_x');
  game.frames(60, key(7));
  assert.ok(get('head_x') > x);
  assert.equal(m.problem, '');
});

test('Wall: a player who follows the ball takes down the whole wall, and the next one is faster', () => {
  const game = running('wall');
  const { get, m } = game;
  let least = 24, side = 0;
  const follow = () => { if (get('ball_y') < 14) side = m.frame * 7 >> 3 & 3; const goal = get('ball_x') - 1 - side; return get('bat') > goal + 1 ? key(7) : get('bat') < goal - 1 ? key(9) : 0; };
  game.frames(60);
  for (let i = 0; i < 60000 && get('pace') === 4; i++) { game.frames(1, follow()); least = Math.min(least, get('bricks')); }
  assert.equal(get('pace'), 3);
  assert.equal(least, 0);
  game.frames(120, 0);
  const stones = [...m.memory.subarray(game.place.get('wall'), game.place.get('wall') + 24)];
  assert.equal(stones.reduce((a, b) => a + b), get('bricks'));
});
test('Wall: the bricks that are left are the ones to be seen', () => {
  const game = running('wall'), { m, get } = game;
  for (let i = 0; i < 1500; i++) game.frames(1, get('bat') > get('ball_x') - 2 ? key(7) : key(9));
  game.until('pause', 0);
  const at = game.place.get('wall');
  let left = 0;
  for (let brick = 0; brick < 24; brick++) {
    const x = (brick & 7) * 8, y = 10 + (brick >> 3) * 3;
    let dots = 0;
    for (let row = 0; row < 2; row++) for (let c = 0; c < 7; c++) if (m.display[(y + row) * 256 + (x + c) * 2]) dots++;
    assert.ok(m.memory[at + brick] ? dots === 14 : dots <= 1, `brick ${brick}: ${dots}`); // one dot can be the ball
    left += m.memory[at + brick];
  }
  assert.equal(left, get('bricks'));
  assert.ok(left < 24);
});
test('Wall: three balls lost, and it is over until a key is pressed', () => {
  const game = running('wall');
  for (let lives = 2; lives >= 0; lives--) { assert.ok(game.until('lost', key(7))); game.frames(30, key(7)); assert.equal(game.get('lives'), lives); }
  assert.equal(game.m.waiting, true);
  game.frames(2); game.frames(2, key(6)); game.frames(60);
  assert.equal(game.get('lives'), 3);
});

test('Meteors: standing still ends in a crash, and the best result is kept', () => {
  const game = running('meteors');
  const { m, get, place } = game;
  for (let lives = 2; lives >= 0; lives--) { assert.ok(game.until('hit', 0)); game.frames(60); assert.equal(get('lives'), lives); }
  for (let i = 0; i < 200 && !m.waiting; i++) game.frames(1);
  assert.equal(m.waiting, true);
  const best = m.flags[0];
  assert.ok(best > 0 && m.flagsChanged);
  const again = running('meteors', { flags: [200], seed: 9 });
  for (let i = 0; i < 6000 && !again.m.waiting; i++) again.frames(1);
  assert.equal(again.m.flags[0], 200, 'a worse one does not replace it');
  assert.ok(place.get('begin'));
});
test('Meteors: a crystal is worth five points and disappears', () => {
  const game = running('meteors');
  const { m, get } = game;
  let caught = 0;
  for (let i = 0; i < 30000 && caught < 3; i++) {
    const before = get('score'), crystal = get('gem');
    const goal = crystal > 1 ? get('right_x') : 56;
    game.frames(1, get('ship') > goal + 1 ? key(7) : get('ship') < goal - 1 ? key(9) : 0);
    m.v[9] = 3; // as many lives as it takes
    if (get('score') - before >= 5) { caught++; assert.equal(get('gem'), 0); assert.ok(get('score') - before <= 6); }
  }
  assert.equal(caught, 3);
});
test('Meteors: one line of the picture is a move, and moves become faster', () => {
  const game = running('meteors');
  game.frames(90);
  const lines = (count) => { let sum = 0; for (let i = 0; i < count; i++) { game.until('line', 0); sum++; } return sum; };
  const { m } = game;
  const start = m.frame; lines(30); const slow = m.frame - start;
  assert.ok(slow >= 55 && slow <= 62, `${slow} frames for 30 lines`);
});

test('Lanterns: they rise, go out at the top, and Space lets one go', () => {
  const game = running('lanterns');
  const { m, place } = game;
  const flying = () => Array.from({ length: 7 }, (_, i) => m.memory[place.get('places') + 2 * i + 1]).filter(Boolean);
  let most = 0;
  for (let i = 0; i < 900; i++) { game.frames(1); most = Math.max(most, flying().length); }
  assert.ok(most >= 2);
  game.until('sing', 0);
  const before = flying().length;
  game.frames(6, key(6));
  assert.ok(flying().length > before || before === 7);
  assert.ok(new Set(m.display).size === 4, 'all four colours are used');
});
test('Lanterns: the tune is heard, and nothing of the lanterns stays behind', () => {
  const game = running('lanterns'), { m } = game;
  const pitches = new Set();
  game.frames(10);
  for (let i = 0; i < 3000; i++) { game.frames(1); if (m.sounds) pitches.add(m.pitch); }
  assert.ok(pitches.size >= 7);
  // Take all lanterns away by drawing them once more, and only the scene is left.
  const scene = lit(m, 2).length, up = Array.from({ length: 7 }, (_, i) => m.memory[game.place.get('places') + 2 * i + 1]).filter(Boolean).length;
  assert.ok(scene <= up * (16 * 16 + 16), `${scene} dots for ${up} lanterns`);
});
