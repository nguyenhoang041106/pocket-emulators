import test from 'node:test';
import assert from 'node:assert/strict';
import { darkBus, pass } from './helpers-screen.js';
import { hex } from './helpers-cpu.js';

// Nothing is ever heard, but a game may ask at ff26 which of the four channels are still playing.

const NR10 = 0xff10, NR11 = 0xff11, NR12 = 0xff12, NR13 = 0xff13, NR14 = 0xff14, NR50 = 0xff24, NR51 = 0xff25, NR52 = 0xff26;
const DIV = 0xff04;
const STEP = 2048, LENGTH = 2 * STEP; // machine cycles: 512 and 256 times in a second

/** The registers of each channel, and what its volume and longest length are. */
const CHANNELS = [
  { name: '1', length: 0xff11, volume: 0xff12, go: 0xff14, loud: 0xf0, silent: 0x07, longest: 64 },
  { name: '2', length: 0xff16, volume: 0xff17, go: 0xff19, loud: 0x08, silent: 0x07, longest: 64 },
  { name: '3', length: 0xff1b, volume: 0xff1a, go: 0xff1e, loud: 0x80, silent: 0x7f, longest: 256 },
  { name: '4', length: 0xff20, volume: 0xff21, go: 0xff23, loud: 0xf0, silent: 0x07, longest: 64 },
];

/** A machine whose sound has just been switched on, with the divider at 0. The first step comes after STEP cycles. */
function machine() {
  const bus = darkBus();
  bus.poke(NR52, 0x00);
  bus.poke(DIV, 0);
  pass(bus, 1);
  bus.poke(NR52, 0x80);
  return bus;
}
const playing = (bus) => bus.peek(NR52) & 0x0f;
/** How many times the lengths count until channel `index` is over. */
function countsUntilOver(bus, index) {
  for (let counts = 1; counts <= 300; counts++) {
    pass(bus, LENGTH);
    if (!(playing(bus) & (1 << index))) return counts;
  }
  return 'never';
}

test('the start-up program leaves the first channel on, and nothing ends it', () => {
  const bus = darkBus();
  assert.equal(hex(bus.peek(NR52)), 'f1');
  pass(bus, 100 * LENGTH);
  assert.equal(hex(bus.peek(NR52)), 'f1');
});

CHANNELS.forEach(({ name, length, volume, go, loud, silent, longest }, index) => {
  const bit = 1 << index;

  test(`channel ${name} plays from its start until its length is over`, () => {
    const bus = machine();
    bus.poke(volume, loud);
    bus.poke(length, longest - 3);
    bus.poke(go, 0xc0);
    assert.equal(playing(bus), bit);
    pass(bus, STEP - 1 + 2 * LENGTH - 1);
    assert.equal(playing(bus), bit);
    pass(bus, 1);
    assert.equal(playing(bus), 0);
  });

  test(`channel ${name} plays on without a length`, () => {
    const bus = machine();
    bus.poke(volume, loud);
    bus.poke(length, longest - 3);
    bus.poke(go, 0x80);
    assert.equal(countsUntilOver(bus, index), 'never');
  });

  test(`channel ${name} starts with the longest length when none is left`, () => {
    const bus = machine();
    bus.poke(volume, loud);
    bus.poke(go, 0xc0);
    assert.equal(countsUntilOver(bus, index), longest);
    bus.poke(go, 0x80);
    assert.equal(playing(bus), bit);
  });

  test(`channel ${name} keeps the rest of its length when it starts again`, () => {
    const bus = machine();
    bus.poke(volume, loud);
    bus.poke(length, longest - 10);
    bus.poke(go, 0xc0);
    pass(bus, 4 * LENGTH);
    bus.poke(go, 0xc0);
    assert.equal(countsUntilOver(bus, index), 6);
  });

  test(`channel ${name} is off while its volume is switched off`, () => {
    const bus = machine();
    bus.poke(volume, silent);
    bus.poke(go, 0x80);
    assert.equal(playing(bus), 0);
    bus.poke(volume, loud);
    assert.equal(playing(bus), 0, 'the volume alone does not start it');
    bus.poke(go, 0x00);
    assert.equal(playing(bus), 0, 'nor does the register without its upper bit');
    bus.poke(go, 0x80);
    assert.equal(playing(bus), bit);
    bus.poke(volume, silent);
    assert.equal(playing(bus), 0);
  });

  test(`channel ${name}: switching the length on between two counts can count once more`, () => {
    const late = machine(); // the next step does not count
    late.poke(volume, loud);
    late.poke(length, longest - 2);
    late.poke(go, 0x80);
    pass(late, STEP);
    late.poke(go, 0x40);
    late.poke(go, 0x40);
    assert.equal(playing(late), bit, 'one of two is left: the second time the length was on already');
    late.poke(go, 0x00);
    late.poke(go, 0x40);
    assert.equal(playing(late), 0);

    const early = machine();
    early.poke(volume, loud);
    early.poke(length, longest - 1);
    early.poke(go, 0x80);
    early.poke(go, 0x40);
    assert.equal(playing(early), bit, 'the next step counts, so nothing happens now');
  });

  test(`channel ${name}: starting without a length between two counts takes nothing off`, () => {
    const bus = machine();
    bus.poke(volume, loud);
    bus.poke(length, longest - 1);
    pass(bus, STEP);
    bus.poke(go, 0x80);
    assert.equal(playing(bus), bit);
    bus.poke(length, longest);
    pass(bus, LENGTH);
    bus.poke(go, 0x80);
    pass(bus, STEP);
    bus.poke(go, 0x40);
    assert.equal(countsUntilOver(bus, index), longest);
  });

  test(`channel ${name} is loud enough with any one bit of its volume`, () => {
    for (let one = 0x80; one > 0; one >>= 1) {
      const bus = machine();
      bus.poke(volume, one);
      bus.poke(go, 0x80);
      assert.equal(playing(bus), one >= (index === 2 ? 0x80 : 0x08) ? bit : 0, hex(one));
    }
  });

  test(`channel ${name}: starting between two counts with no length left loses one`, () => {
    const bus = machine();
    bus.poke(volume, loud);
    pass(bus, STEP);
    bus.poke(go, 0xc0);
    assert.equal(countsUntilOver(bus, index), longest - 1);
  });
});

test('channels are apart from each other', () => {
  const bus = machine();
  for (const { volume, loud, length, longest, go } of CHANNELS) {
    bus.poke(volume, loud);
    bus.poke(length, longest - 5);
    bus.poke(go, 0x80);
  }
  assert.equal(playing(bus), 0x0f);
  bus.poke(CHANNELS[1].volume, 0x00);
  assert.equal(playing(bus), 0x0d);
  bus.poke(CHANNELS[2].go, 0x40);
  pass(bus, 6 * LENGTH);
  assert.equal(playing(bus), 0x09);
});

test('switching the sound off empties its registers and keeps them empty', () => {
  const bus = machine();
  bus.poke(NR50, 0x77);
  bus.poke(NR12, 0xf3);
  bus.poke(NR14, 0x80);
  bus.poke(0xff30, 0x12);
  bus.poke(NR52, 0x00);
  assert.deepEqual([NR50, NR12, NR52, 0xff30].map((address) => hex(bus.peek(address))), ['00', '00', '70', '12']);
  for (const [address, value] of [[NR50, 0x55], [NR51, 0x55], [NR12, 0xf0], [NR14, 0x80], [0xff31, 0x34]]) bus.poke(address, value);
  assert.deepEqual([NR50, NR51, NR12, NR52, 0xff31].map((address) => hex(bus.peek(address))), ['00', '00', '00', '70', '34']);
  bus.poke(NR52, 0x80);
  assert.deepEqual([NR50, NR12, NR52].map((address) => hex(bus.peek(address))), ['00', '00', 'f0']);
  bus.poke(NR12, 0xf0);
  bus.poke(NR14, 0x80);
  bus.poke(NR52, 0x80);
  assert.equal(hex(bus.peek(NR52)), 'f1', 'switching on what is on changes nothing');
});

test('switching on what is on does not start the steps again', () => {
  const bus = machine();
  bus.poke(NR12, 0xf0);
  bus.poke(NR11, 63);
  bus.poke(NR14, 0xc0);
  pass(bus, STEP); // this step counts and the next does not
  assert.equal(playing(bus), 0);
  bus.poke(NR52, 0x80);
  bus.poke(NR11, 63);
  bus.poke(NR14, 0x80);
  bus.poke(NR14, 0x40);
  assert.equal(playing(bus), 0, 'still between two counts');
});

test('the lengths, and only they, can be set while the sound is off', () => {
  const bus = machine();
  bus.poke(NR52, 0x00);
  bus.poke(NR11, 0xc0 | 60);
  assert.equal(hex(bus.peek(NR11)), '3f');
  bus.poke(NR52, 0x80);
  bus.poke(NR12, 0xf0);
  bus.poke(NR14, 0xc0);
  assert.equal(countsUntilOver(bus, 0), 4);
});

test('the lengths survive switching off, and stand still meanwhile', () => {
  const bus = machine();
  bus.poke(NR12, 0xf0);
  bus.poke(NR11, 54);
  bus.poke(NR14, 0xc0);
  pass(bus, 4 * LENGTH);
  bus.poke(NR52, 0x00);
  pass(bus, 3 * LENGTH);
  bus.poke(NR52, 0x80);
  bus.poke(NR12, 0xf0);
  bus.poke(NR14, 0xc0);
  assert.equal(countsUntilOver(bus, 0), 6);
});

test('after switching on, the very next step counts', () => {
  const bus = machine();
  pass(bus, STEP); // the first cycle after a step that counts, so the next would not
  bus.poke(NR52, 0x00);
  bus.poke(NR52, 0x80);
  bus.poke(NR12, 0xf0);
  bus.poke(NR11, 63);
  bus.poke(NR14, 0xc0);
  pass(bus, STEP - 2);
  assert.equal(playing(bus), 1);
  pass(bus, 1);
  assert.equal(playing(bus), 0);
});

test('clearing the divider at the right moment makes a step', () => {
  const at = (cycles) => {
    const bus = machine();
    bus.poke(NR12, 0xf0);
    bus.poke(NR11, 63);
    bus.poke(NR14, 0xc0);
    pass(bus, cycles);
    bus.poke(DIV, 0);
    pass(bus, 1);
    return playing(bus);
  };
  assert.equal(at(STEP / 2 - 10), 1);
  assert.equal(at(STEP / 2 + 10), 0);
});

// The first channel can slide up or down by itself, and ends when it gets too high.

/** The steps after which the first channel is over: it starts at `pitch` with the slide `sweep`. */
function slide(sweep, pitch, then = () => {}) {
  const bus = machine();
  bus.poke(NR10, sweep);
  bus.poke(NR12, 0xf0);
  bus.poke(NR13, pitch & 0xff);
  bus.poke(NR14, 0x80 | (pitch >> 8));
  then(bus);
  for (let steps = 0; steps < 1000; steps++) {
    if (!playing(bus)) return steps;
    pass(bus, STEP);
  }
  return 'never';
}

test('a slide upwards ends the first channel when it gets too high', () => {
  // It slides at the steps 3, 7, 11 and so on. 1000, 1500, 2250 is too much, and that is found out one slide ahead.
  assert.equal(slide(0x11, 1000), 3);
  assert.equal(slide(0x12, 1000), 3 + 2 * 4, '1250, 1562, 1952, 2440');
  assert.equal(slide(0x21, 1000), 7, 'only every second time');
  assert.equal(slide(0x71, 1000), 3 + 6 * 4);
});

test('it is checked at the start as well', () => {
  assert.equal(slide(0x01, 1400), 0);
  assert.equal(slide(0x01, 1365), 'never', '2047 is just allowed');
  assert.equal(slide(0x01, 1366), 0);
  assert.equal(slide(0x11, 1365), 3);
});

test('without a slide, or downwards, the first channel plays on', () => {
  assert.equal(slide(0x00, 2047), 'never');
  assert.equal(slide(0x70, 1023), 'never');
  assert.equal(slide(0x19, 2047), 'never');
  assert.equal(slide(0x10, 1024), 3, 'a slide by nothing still adds the pitch to itself for the check');
});

test('a slide keeps its own pitch, and hands it on when the channel starts again', () => {
  assert.equal(slide(0x11, 500, (bus) => { bus.poke(NR13, 0xff); bus.poke(NR14, 0x07); }), 11, 'what the game writes later does not count: 750, 1125, 1687, 2530');
  assert.equal(slide(0x11, 900, (bus) => { pass(bus, 3 * STEP); bus.poke(NR14, 0x80 | 0x05); }), 4, '1350, with its lower half from the slide; 1412 would be over at once');
});

test('a slide downwards hands its own pitch on too', () => {
  const again = (upper) => slide(0x19, 672, (bus) => { pass(bus, 3 * STEP); bus.poke(NR10, 0x01); bus.poke(NR14, 0x80 | upper); });
  assert.equal(again(5), 'never', '336 is hexadecimal 150, so it starts at 550');
  assert.equal(again(6), 0, 'and here at 650');
});

test('a slide that is switched on later waits for the eighth time', () => {
  assert.equal(slide(0x01, 1000, (bus) => bus.poke(NR10, 0x11)), 3 + 7 * 4);
  assert.equal(slide(0x01, 1000, (bus) => { pass(bus, 40 * STEP); bus.poke(NR10, 0x11); }), 3 + 15 * 4 - 40);
  assert.equal(slide(0x00, 1024, (bus) => bus.poke(NR10, 0x10)), 'never', 'nothing at the start, so it stays off');
});

test('changing from down to up ends the channel once it has slid down', () => {
  assert.equal(slide(0x19, 1000, (bus) => bus.poke(NR10, 0x11)), 0, 'the check at the start was one downwards');
  assert.equal(slide(0x18, 100, (bus) => bus.poke(NR10, 0x10)), 'never', 'no check yet');
  assert.equal(slide(0x19, 1000, (bus) => bus.poke(NR10, 0x1a)), 'never', 'still down');
});

test('switched on in the second half of a step, the sound leaves the first step out', () => {
  for (const [after, counts, when] of [[STEP / 2 - 2, 1, 'first'], [STEP / 2, 2, 'second']]) {
    const bus = darkBus();
    bus.poke(NR52, 0x00);
    bus.poke(DIV, 0);
    pass(bus, after);
    bus.poke(NR52, 0x80);
    bus.poke(0xff17, 0xf0);
    bus.poke(0xff16, 0x3f); // the length is over at the first count
    bus.poke(0xff19, 0xc0);
    pass(bus, STEP - after + 1);
    assert.equal(playing(bus), counts === 1 ? 0 : 2, `in the ${when} half, after one step`);
    pass(bus, STEP);
    assert.equal(playing(bus), 0, `in the ${when} half, after two steps`);
  }
});
