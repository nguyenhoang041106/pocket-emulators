import assert from 'node:assert/strict';
import test from 'node:test';
import { ALL, lit, machineWith, picture, ran } from './helpers.js';

// A program that sets V0 and V1 to a place, I to the data behind it and draws `height` rows.
const drawAt = (x, y, height, data, before = []) => {
  const words = [...before, 0x6000 | x, 0x6100 | y, 0xa200 + (before.length + 5) * 2, 0xd010 | height, 0x1200 + (before.length + 4) * 2];
  return [...words, ...data];
};
const draw = (x, y, height, data, o = {}, before = []) => {
  const m = machineWith(drawAt(x, y, height, data, before), o);
  for (let i = 0; i < before.length + 5; i++) m.step();
  return m;
};

test('a sprite of the small picture has dots of two by two', () => {
  for (const machine of ALL) {
    const m = draw(3, 2, 2, [0xc001], { machine });
    assert.deepEqual(picture(m, 0, 1, 12, 4), ['............', '...11.......', '..........1.', '............'], machine);
    assert.deepEqual(lit(m).slice(0, 4), ['6,4', '7,4', '8,4', '9,4']);
    assert.equal(lit(m).length, 12);
    assert.equal(m.v[0xf], 0);
  }
});
test('drawing again takes the sprite away and sets the flag', () => {
  for (const machine of ALL) {
    const m = ran([0xa20a, 0xd001, 0xd001, 0x1206, 0x0000, 0x8000], { machine }, 5);
    assert.equal(lit(m).length, 0, machine);
    assert.equal(m.v[0xf], 1, machine);
  }
  const next = ran([0xa20c, 0xd001, 0x6001, 0xd011, 0x1208, 0x0000, 0x8000], { machine: 'xochip' }, 4);
  assert.equal(next.v[0xf], 0, 'beside each other they do not touch');
});
test('a sprite that starts outside starts at the other side', () => {
  for (const machine of ALL) assert.deepEqual(lit(draw(64 + 5, 32 + 3, 1, [0x8000], { machine })).slice(0, 2), ['10,6', '11,6'], machine);
  assert.deepEqual(lit(draw(128 + 5, 64 + 3, 1, [0x8000], { machine: 'superchip' }, [0x00ff])), ['5,3']);
});
test('a sprite over the edge is cut off, or comes back in on the XO-CHIP', () => {
  for (const machine of ALL) {
    const dots = lit(draw(62, 31, 2, [0xffff], { machine })).length / 4;
    assert.equal(dots, machine === 'xochip' ? 16 : 2, machine);
  }
  assert.deepEqual(picture(draw(62, 31, 2, [0xf0f0], { machine: 'xochip' }), 0, 0, 3, 1), ['11.']);
});
test('clearing the picture', () => {
  for (const machine of ALL) assert.equal(lit(ran([0xd005, 0x00e0], { machine }, 3)).length, 0, machine);
});

test('the large picture has 128 by 64 dots, and a sprite of height 0 has 16 by 16', () => {
  const data = Array.from({ length: 16 }, (_, row) => (row === 0 ? 0xffff : row === 15 ? 0x8001 : 0x0000));
  const m = draw(100, 40, 0, data, { machine: 'superchip' }, [0x00ff]);
  assert.equal(m.hires, true);
  assert.equal(lit(m).length, 18);
  assert.ok(lit(m).includes('115,55') && lit(m).includes('100,55') && lit(m).includes('115,40'));
});
test('height 0 in the small picture: nothing, 16 by 16, or 8 by 16 on the calculator', () => {
  const data = new Array(16).fill(0xffff);
  const size = (machine) => lit(draw(0, 0, 0, data, { machine })).length / 4;
  assert.deepEqual(ALL.map(size), [0, 256, 128, 256]);
});
test('changing the size clears the picture, except on the calculator', () => {
  const left = (machine, word) => lit(ran([word === 0x00fe ? 0x00ff : 0x00fe, 0xd005, word], { machine })).length;
  for (const word of [0x00fe, 0x00ff]) {
    assert.equal(left('superchip', word), 0);
    assert.equal(left('xochip', word), 0);
    assert.ok(left('hp48', word) > 0);
  }
});
test('the calculator counts the rows that touch or fall off the bottom of the large picture', () => {
  const rows = (y, times, x = 0) => {
    const m = machineWith([0x00ff, 0xa20e, 0x6000 | x, 0x6100 | y, ...new Array(times).fill(0xd014), 0x1210, 0x8000, 0x8080, 0x8080].slice(0, 20), { machine: 'hp48' });
    m.memory.set([0x80, 0x80, 0x00, 0x80], 0x20e);
    for (let i = 0; i < 4 + times; i++) m.step();
    return m.v[0xf];
  };
  assert.equal(rows(0, 1), 0);
  assert.equal(rows(0, 2), 3);
  assert.equal(rows(62, 1), 2);
  assert.equal(rows(62, 2), 4);
});

const DOT = [0x8000]; // one dot
const scrolled = (word, o, hires) => lit(draw(10, 10, 1, DOT, o, hires ? [0x00ff] : []) && (() => {
  const m = machineWith([hires ? 0x00ff : 0x00fe, 0x600a, 0x610a, 0xa20c, 0xd011, word, 0x8000], { ...o });
  for (let i = 0; i < 7 && m.pc < 0x20c; i++) m.step();
  return m;
})())[0];
test('scrolling moves by whole dots of the current size, and by half ones on the calculator', () => {
  for (const machine of ['superchip', 'hp48', 'xochip']) {
    assert.equal(scrolled(0x00c3, { machine }, true), '10,13', machine);
    assert.equal(scrolled(0x00fb, { machine }, true), '14,10', machine);
    assert.equal(scrolled(0x00fc, { machine }, true), '6,10', machine);
  }
  assert.equal(scrolled(0x00d3, { machine: 'xochip' }, true), '10,7');
  for (const machine of ['superchip', 'xochip']) {
    assert.equal(scrolled(0x00c3, { machine }, false), '20,26', machine);
    assert.equal(scrolled(0x00fb, { machine }, false), '28,20', machine);
    assert.equal(scrolled(0x00fc, { machine }, false), '12,20', machine);
  }
  assert.equal(scrolled(0x00d3, { machine: 'xochip' }, false), '20,14');
  assert.equal(scrolled(0x00c3, { machine: 'hp48' }, false), '20,23');
  assert.equal(scrolled(0x00fb, { machine: 'hp48' }, false), '24,20');
  assert.equal(scrolled(0x00fc, { machine: 'hp48' }, false), '16,20');
});
test('what scrolls out does not come back in', () => {
  for (const word of [0x00cf, 0x00df, 0x00fb, 0x00fc]) {
    const m = ran([0xd005, ...new Array(40).fill(word)], { machine: 'xochip' });
    assert.equal(lit(m).length, 0, word.toString(16));
  }
});

test('the two planes are drawn, cleared and scrolled on their own', () => {
  const o = { machine: 'xochip' };
  const both = machineWith([0xf301, 0xa20a, 0xd002, 0xd002, 0x1208, 0xc000, 0xa000], o);
  for (let i = 0; i < 3; i++) both.step();
  assert.deepEqual(picture(both, 0, 0, 4, 2), ['#12.'.replace('1', '1'), '....'], 'first the rows of plane 1, then those of plane 2');
  assert.equal(both.v[0xf], 0);
  both.step();
  assert.equal(both.v[0xf], 1);
  assert.equal(lit(both).length, 0);

  const second = ran([0xa20a, 0xd001, 0xf201, 0xd001, 0x1208, 0x8000], o, 4);
  assert.deepEqual(picture(second, 0, 0, 1, 1), ['#']);
  assert.equal(second.v[0xf], 0, 'the planes do not touch each other');
  const cleared = ran([0xa20c, 0xf301, 0xd001, 0xf101, 0x00e0, 0x120a, 0x8080], o, 5);
  assert.deepEqual(picture(cleared, 0, 0, 1, 1), ['2']);
  const moved = ran([0xa20c, 0xf301, 0xd001, 0xf201, 0x00c1, 0x120a, 0x8080], o, 5);
  assert.deepEqual(picture(moved, 0, 0, 1, 2), ['1', '2']);
  const none = ran([0xa20a, 0xf001, 0xd001, 0x6000, 0x1208, 0x8080], o, 4);
  assert.equal(lit(none).length, 0);
});
test('changing the size clears both planes', () => {
  assert.equal(lit(ran([0xf201, 0xd005, 0xf101, 0x00ff], { machine: 'xochip' })).length, 0);
});
test('a large sprite in both planes takes 64 bytes', () => {
  const m = machineWith([0x00ff, 0xf301, 0xa20a, 0xd000, 0x1208, ...new Array(16).fill(0xffff), ...new Array(16).fill(0xff00)], { machine: 'xochip' });
  for (let i = 0; i < 4; i++) m.step();
  assert.equal(lit(m, 1).length, 256);
  assert.equal(lit(m, 2).length, 128);
});
