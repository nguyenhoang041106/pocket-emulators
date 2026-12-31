import assert from 'node:assert/strict';
import test from 'node:test';
import { hex } from './helpers-cpu.js';
import { darkBus, darkColorBus } from './helpers-screen.js';

// The bits that read as 1 whatever was written, from ff10 to ff25, as they are known from the real machines.
const HIDDEN = [0x80, 0x3f, 0x00, 0xff, 0xbf, 0xff, 0x3f, 0x00, 0xff, 0xbf, 0x7f, 0xff, 0x9f, 0xff, 0xbf, 0xff, 0xff, 0x00, 0x00, 0xbf, 0x00, 0x00];

for (const [machine, make] of [['first Game Boy', darkBus], ['Game Boy Color', darkColorBus]]) {
  test(`the registers of the sound hide the same bits as on the ${machine}`, () => {
    const bus = make();
    bus.poke(0xff26, 0x80);
    HIDDEN.forEach((mask, i) => {
      for (const value of [0x00, 0x55, 0xaa, 0xff]) {
        bus.poke(0xff10 + i, value);
        assert.equal(hex(bus.peek(0xff10 + i)), hex(value | mask), `ff${hex(0x10 + i)}`);
      }
    });
  });
  test(`the screen's registers keep every bit on the ${machine}`, () => {
    const bus = make();
    for (const address of [0xff42, 0xff43, 0xff45, 0xff47, 0xff48, 0xff49, 0xff4a, 0xff4b]) {
      for (const value of [0x55, 0xaa]) { bus.poke(address, value); assert.equal(hex(bus.peek(address)), hex(value), address.toString(16)); }
    }
  });
}
test('what is written behind the sprites is lost', () => {
  for (const bus of [darkBus(), darkColorBus()]) {
    for (let address = 0xfe00; address < 0xff00; address++) bus.poke(address, 0x5a);
    assert.equal(bus.oam.length, 0xa0);
    assert.ok(bus.oam.every((byte) => byte === 0x5a));
    assert.notEqual(bus.peek(0xfea5), 0x5a);
  }
});
