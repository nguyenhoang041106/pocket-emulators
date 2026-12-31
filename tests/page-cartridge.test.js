import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { assemble } from '../src/gameboy/assembler.js';
import { CARTRIDGES } from '../src/gameboy/programs/index.js';
import { openPage, shades } from './helpers-page.js';

const [{ name: NAME, source }] = CARTRIDGES;
const place = (wanted) => [...assemble(source).names].find(([, name]) => name === wanted)[0].toString(16).padStart(4, '0');
const box = (p, name) => [...p.document.querySelectorAll('.value')].find((one) => one.firstChild.textContent === name).querySelector('input');
const begun = async (options) => { const p = await openPage(options); await p.card(NAME); await p.run(20); await p.type('Enter'); await p.run(5); return p; };
const goTo = async (p, id, text) => { p.$(id).value = text; p.$(id).dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Enter' })); await p.settle(); };

test('the cartridge of the page is played like any other, and is not put on the list of files', async () => {
  const p = await begun();
  assert.match(p.text('about'), /jar/);
  assert.equal(p.shown('warnings'), false);
  assert.equal(p.shown('model'), true, 'it can be played on both machines');
  assert.match(p.text('battery-about'), /by itself/);
  await p.click('go-home');
  assert.equal(p.shown('recent'), false);
});
test('its card shows the title, and its buttons have their names', async () => {
  const p = await openPage(), canvas = p.cards()[0].querySelector('canvas'), seen = new Set();
  for (let y = 0; y < 144; y += 2) for (let x = 0; x < 160; x += 2) seen.add(p.colour(x, y, canvas).join());
  assert.ok(seen.size > 5, `${seen.size} colours`);
  assert.deepEqual([...p.$('joypad').children].map((one) => one.getAttribute('aria-label')).sort(), ['A', 'B', 'Down', 'Left', 'Right', 'Select', 'Start', 'Up']);
});
test('its places have names in the debugger', async () => {
  const p = await begun();
  await p.click('tab-debugger');
  await goTo(p, 'list-at', 'play.loop');
  const names = p.$('listing').textContent;
  assert.match(names, /play\.loop/);
  assert.match(names, /CALL frame/i);
  assert.match(names, /CALL move_flies/i);
  [...p.$('listing').querySelectorAll('button')].find((one) => /CALL move_jar/i.test(one.textContent)).click();
  await p.run(5);
  assert.match(p.text('state'), /breakpoint/);
  await p.click('restart');
  assert.match(p.$('listing').textContent, /[a-z_]+/, 'also after a new start');
  await goTo(p, 'list-at', 'catch'); assert.match(p.$('listing').textContent, /catch/);
});
test('a saved moment of it opens again from its file, on a page that plays something else', async () => {
  const p = await begun();
  p.down('ArrowRight'); await p.run(40); p.up('ArrowRight'); await p.run(2);
  await p.click('save-file');
  const file = await p.handed(), q = await openPage();
  await q.open(shades(), 'Shades.gb');
  await q.open(file, p.downloads.at(-1).name);
  assert.equal(q.text('name'), NAME);
  await q.click('tab-debugger');
  const jar = async (page) => { await goTo(page, 'memory-at', 'jar_x'); return page.$('dump').textContent.split('\n')[0]; };
  await p.click('tab-debugger');
  assert.equal(await jar(q), await jar(p));
  await goTo(q, 'list-at', 'play'); assert.match(q.$('listing').textContent, /play/);
});
test('its best result is there again when the page is opened the next time', async () => {
  const browser = new IDBFactory(), p = await begun({ browser });
  await p.click('tab-debugger');
  await goTo(p, 'list-at', 'catch');
  [...p.$('listing').querySelectorAll('button')].find((one) => one.textContent.includes(place('catch').toUpperCase())).click();
  await p.run(5);
  assert.match(p.text('state'), /breakpoint/);
  for (const [name, value] of [['AF', '4200'], ['PC', place('save_best')]]) { // instead of a minute of good play
    box(p, name).value = value;
    box(p, name).dispatchEvent(new p.window.Event('change'));
  }
  for (let i = 0; i < 12; i++) await p.click('step');
  await p.leave();
  const q = await openPage({ browser });
  await q.card(NAME);
  await q.run(20);
  await q.click('tab-debugger');
  await goTo(q, 'memory-at', 'best');
  assert.match(q.$('dump').textContent, /42/);
});
