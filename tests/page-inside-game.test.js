import assert from 'node:assert/strict';
import test from 'node:test';
import { colours, openPage, rom, COUNTER, shades } from './helpers-page.js';
import { waitingRom } from './helpers-games.js';
import { makeRom } from './helpers-cartridge.js';

const enter = async (p, id, text) => { p.$(id).value = text; p.$(id).dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Enter' })); await p.settle(); };
const row = (p, address) => p.listing().find((one) => one.textContent.startsWith(address));
async function inside(bytes, name = 'Game.gb', frames = 20) {
  const p = await openPage();
  p.listing = () => [...p.$('listing').querySelectorAll('button')];
  await p.open(bytes, name);
  await p.click('tab-debugger');
  await p.run(frames);
  return p;
}

test('a game can be stepped on and back, by instructions and by frames', async () => {
  const p = await inside(waitingRom());
  assert.equal(p.text('debugger-empty'), '');
  await p.click('step'); assert.equal(p.text('state'), 'Paused');
  const frame = Number(p.register('Frame'));
  await p.type('Period'); assert.equal(Number(p.register('Frame')), frame + 1);
  await p.type('F10'); await p.type('F10'); const pc = p.register('PC'), time = Number(p.register('Step'));
  await p.type('F10'); assert.equal(Number(p.register('Step')), time + 1); assert.notEqual(p.register('PC'), pc);
  await p.type('F9'); assert.equal(p.register('PC'), pc); assert.equal(Number(p.register('Step')), time);
  await p.type('Comma'); await p.click('frame-back'); assert.equal(Number(p.register('Frame')), frame);
  assert.equal(p.listing().filter((one) => one.classList.contains('now')).length, 1);
});
test('over and out take a subroutine as one step', async () => {
  const p = await inside(waitingRom());
  await enter(p, 'list-at', '017F'); await p.click(row(p, '017F')); await p.run(5);
  assert.equal(p.text('state'), 'Stopped at a breakpoint'); assert.match(row(p, '017F').textContent, /CD 90 01.*CALL 0x0190/);
  await p.type('F8'); assert.equal(p.register('PC'), '0182');
  await p.click('step-back'); assert.equal(p.register('PC'), '019E', 'the last instruction of the subroutine');
  await p.click('step-out'); assert.equal(p.register('PC'), '0182');
});
test('breakpoints: a game stops there, goes on, comes back, and keeps them when it starts again', async () => {
  const p = await inside(waitingRom());
  await p.click('point-back'); assert.match(p.note(), /no breakpoint yet/);
  await enter(p, 'list-at', '0x0193'); await p.click(row(p, '0193')); await p.run(5);
  assert.equal(p.text('state'), 'Stopped at a breakpoint'); assert.equal(p.register('PC'), '0193');
  const frame = Number(p.register('Frame'));
  await p.click('pause'); await p.run(5); assert.equal(Number(p.register('Frame')), frame + 1);
  await p.click('point-back'); assert.equal(Number(p.register('Frame')), frame); assert.equal(p.register('PC'), '0193');
  await p.click('restart'); await p.run(20); assert.equal(p.text('state'), 'Stopped at a breakpoint');
  assert.match(row(p, '0193').className, /stop/);
});
test('a breakpoint belongs to one bank of the game', async () => {
  // Shows bank 2 and then bank 1, both with the same program at 4000, which counts in B or in C.
  const p = await inside(makeRom({ type: 0x01, banks: 4, bytes: {
    0x0100: [0x00, 0xc3, 0x50, 0x01], 0x0150: [0x3e, 0x02, 0xea, 0x00, 0x20, 0xcd, 0x00, 0x40, 0x3e, 0x01, 0xea, 0x00, 0x20, 0xcd, 0x00, 0x40, 0x18, 0xee],
    0x4000: [0x0c, 0xc9], 0x8000: [0x04, 0xc9],
  } }));
  await p.click('step'); for (let i = 0; i < 20 && (p.register('PC') !== '4000' || p.register('Bank') !== '2'); i++) await p.click('step');
  await p.click(p.$('listing').querySelector('.now'));
  assert.match(p.$('listing').querySelector('.now').textContent, /INC B/);
  for (let i = 0; i < 3; i++) { await p.click('pause'); await p.run(1); assert.deepEqual([p.register('PC'), p.register('Bank')], ['4000', '2']); }
});
test('registers can be changed by hand while the game is paused', async () => {
  const p = await inside(waitingRom());
  const [af, bc] = p.document.querySelectorAll('#registers input'), [pc] = p.document.querySelectorAll('#values input');
  assert.equal(af.disabled, true);
  await p.click('step'); assert.equal(af.disabled, false);
  const change = async (input, value) => { input.value = value; input.dispatchEvent(new p.window.Event('change')); await p.settle(); };
  await change(af, 'ffff'); assert.equal(p.register('AF'), 'FFF0', 'F has no lower half'); assert.equal(p.register('Flags'), 'ZNHC');
  await change(bc, '12'); assert.equal(p.register('BC'), '0012');
  await change(pc, '0195'); assert.equal(p.register('PC'), '0195');
  await p.click('step'); assert.equal(p.register('BC'), '0012'); await p.click('step-back'); assert.equal(p.register('PC'), '0195');
});
test('a game that was stopped by a wrong byte can be led on', async () => {
  const p = await inside(shades({ bytes: { 0x0300: [0x18, 0xfe] } })); await p.type('Enter'); await p.run(3);
  assert.match(p.text('state'), /no instruction/); assert.equal(p.$('pause').disabled, true);
  const [pc] = p.document.querySelectorAll('#values input');
  pc.value = '0300'; pc.dispatchEvent(new p.window.Event('change')); await p.run(1);
  assert.equal(p.text('state'), 'Paused'); await p.click('pause'); await p.run(3); assert.equal(p.text('state'), '');
});
test('the memory follows HL or stays at a place, up to the end', async () => {
  const p = await inside(waitingRom()); await p.click('step');
  assert.equal(p.text('follow-i'), 'Follow HL');
  await enter(p, 'memory-at', '0104'); assert.match(p.$('dump').textContent, /^0100 {2}00 C3 50 01/);
  await enter(p, 'memory-at', 'FFFF'); assert.match(p.$('dump').textContent, /^FF80/); assert.match(p.$('dump').textContent, /11 *\n$/, 'the interrupts that the game wants');
  await enter(p, 'memory-at', 'LCDC'); assert.match(p.$('dump').textContent, /^FF40 {2}91/);
  await p.click('follow-i'); assert.equal(p.$('dump').querySelector('b').textContent.length, 2);
});
test('the program is shown with the instructions before it, though they are not equally long', async () => {
  const p = await inside(waitingRom()); await enter(p, 'list-at', '0197'); await p.click(row(p, '0197')); await p.click('follow'); await p.run(5);
  await p.click('follow'); await p.click('follow'); await p.click('step');
  await enter(p, 'list-at', '0190'); assert.deepEqual(p.listed().slice(0, 3).map((text) => text.replace(/ +/g, ' ')), ['0190FA 00 C0LD A, [0xC000]', '019380ADD A, B', '0194EA 00 C0LD [0xC000], A']);
  p.$('listing').dispatchEvent(new p.window.WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true })); await p.settle();
  assert.match(p.listed()[0], /^0197/);
  p.$('listing').dispatchEvent(new p.window.WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true })); await p.settle();
  assert.match(p.listed()[0], /^0190/);
});
test('the tiles are shown as pictures, and a click leads to their bytes', async () => {
  const p = await inside(waitingRom({ bytes: { 0x0150: [0x3e, 0xff, 0xea, 0x20, 0x80, 0xea, 0x23, 0x80, 0x21, 0x00, 0x80, 0x18, 0xfe] } }), 'Tiles.gb', 5); // ff to 8020 and 8023
  await p.click('step');
  const dot = (x, y) => p.colour(x, y, p.$('tiles')).slice(0, 3).join();
  assert.deepEqual([p.$('tiles').width, p.$('tiles').height], [128, 192]);
  assert.equal(new Set([dot(0, 0), dot(16, 0), dot(16, 1)]).size, 3); assert.equal(dot(0, 0), dot(24, 0)); assert.equal(dot(16, 0), dot(23, 0));
  p.$('tiles').getBoundingClientRect = () => ({ left: 10, top: 20, width: 256, height: 384 });
  p.$('tiles').dispatchEvent(new p.window.MouseEvent('click', { clientX: 10 + 2 * 16 + 5, clientY: 20 + 5, bubbles: true })); await p.settle();
  assert.match(p.$('dump').textContent, /^8020 {2}FF 00 00 FF/); assert.match(p.text('tile-about'), /Tile 2 at 8020/);
  assert.equal(p.shown('tile-bank'), false);
  assert.notDeepEqual(p.colour(0, 0, p.$('tile')), p.colour(0, 2, p.$('tile')), 'and one is shown large');
});
test('a Color has two banks of tiles, and palettes of its own', async () => {
  const p = await inside(colours({ bytes: { 0x0150: [0x3e, 0x01, 0xe0, 0x4f, 0x3e, 0xff, 0xea, 0x00, 0x80, 0x3e, 0x80, 0xe0, 0x68, 0x3e, 0x1f, 0xe0, 0x69, 0xaf, 0xe0, 0x69, 0x18, 0xfe] } }), 'Banks.gbc', 5);
  await p.click('step');
  const dot = () => p.colour(0, 0, p.$('tiles')).join();
  const before = dot(); await p.click('tile-bank'); assert.notEqual(dot(), before); assert.equal(p.$('tile-bank').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(p.colour(0, 0, p.$('palettes')), [255, 0, 0, 255]);
  assert.equal(p.register('Speed'), '1');
});
test('the first Game Boy has a palette for the background and two for the sprites', async () => {
  const p = await inside(waitingRom({ bytes: { 0x0150: [0x3e, 0xe4, 0xe0, 0x47, 0x3e, 0x1b, 0xe0, 0x48, 0x3e, 0x24, 0xe0, 0x49, 0x18, 0xfe] } }), 'Palettes.gb', 5);
  await p.click('step');
  const row = (group, y) => [0, 1, 2, 3].map((i) => p.colour(group * 5 + i, y, p.$('palettes')).join());
  const [white, light, dark, black] = row(0, 0), none = '0,0,0,0';
  assert.equal(new Set([white, light, dark, black, none]).size, 5);
  assert.deepEqual(row(1, 0), [none, none, none, none]);
  assert.deepEqual(row(0, 3), [none, dark, light, white]);
  assert.deepEqual(row(1, 3), [none, light, dark, white]);
  assert.deepEqual(row(2, 3), [none, none, none, none]);
});
test('a tile is shown large as it is in the memory, and the last one can be clicked', async () => {
  const p = await inside(waitingRom()); await p.click('step');
  await enter(p, 'memory-at', '0150');
  const bytes = p.$('dump').textContent.slice(6).split(/ +/), number = (x, y) => [0, 1].reduce((sum, i) => sum + (parseInt(bytes[y * 2 + i], 16) >> 7 - x & 1) * (i + 1), 0);
  const colours = [0, 1, 2, 3].map(() => new Set());
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) colours[number(x, y)].add(p.colour(x, y, p.$('tile')).join());
  assert.ok(colours.every((set) => set.size <= 1)); assert.ok(new Set(colours.flatMap((set) => [...set])).size > 1);
  p.$('tiles').getBoundingClientRect = () => ({ left: 0, top: 0, width: 128, height: 192 });
  p.$('tiles').dispatchEvent(new p.window.MouseEvent('click', { clientX: 128, clientY: 192, bubbles: true })); await p.settle();
  assert.match(p.text('tile-about'), /Tile 383 at 97F0/);
});
test('the debugger changes with the kind of machine', async () => {
  const p = await inside(waitingRom()); await p.click('step');
  assert.equal(p.shown('tiles'), true); assert.match(p.$('registers').textContent, /^AFBCDEHL$/);
  await p.open(rom(COUNTER)); await p.run(3); await p.click('step');
  assert.equal(p.shown('tiles'), false); assert.match(p.$('registers').textContent, /^V0V1/); assert.equal(p.text('follow-i'), 'Follow I');
  await p.click('undo'); await p.run(2); assert.match(p.$('registers').textContent, /^AFBC/);
});
