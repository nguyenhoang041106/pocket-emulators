import assert from 'node:assert/strict';
import test from 'node:test';
import { COUNTER, counting, openPage, rom } from './helpers-page.js';
import { COLOURS, parts } from '../src/app/picture.js';

test('a moment is saved in a slot, loaded, and undone', async () => {
  const p = await counting();
  await p.click('tab-program');
  assert.equal(p.$('load').disabled, true);
  await p.type('KeyL'); assert.equal(p.note(), 'Slot 1 is empty.');
  await p.type('KeyK'); assert.equal(p.note(), 'Saved in slot 1.');
  assert.match(p.text('slot-info'), /Slot 1: \d+ Dec/);
  const saved = Number(p.register('Frame'));
  await p.run(100); await p.type('KeyL');
  assert.ok(Number(p.register('Frame')) < saved + 10);
  await p.click('undo'); await p.run(6); assert.ok(Number(p.register('Frame')) > saved + 90);
  await p.click(p.$('slots').children[1]); assert.equal(p.text('slot-info'), 'Slot 2: empty');
});
test('saving over a moment can be undone', async () => {
  const p = await counting(); await p.click('tab-program');
  await p.click('save'); await p.run(100); await p.click('save'); await p.click('undo'); await p.click('load'); await p.run(6);
  assert.ok(Number(p.register('Frame')) < 60);
});
test('moments, settings, looks, the list and the text are there again next time', async () => {
  const first = await counting(); await first.click('tab-program');
  await first.click('save');
  await first.set('machine', 'superchip');
  await first.set('colours', 'Paper');
  await first.set('smooth', false);
  await first.write('CLS ; mine');
  await first.set('title', 'Mine');

  const p = await openPage({ browser: first.browser });
  assert.equal(p.$('colours').value, 'Paper'); assert.equal(p.$('smooth').checked, false);
  assert.equal(p.$('source').value, 'CLS ; mine'); assert.equal(p.$('title').value, 'Mine');
  assert.equal(p.cards('recent-cards').length, 1);
  await p.card('Counter', 'recent-cards');
  assert.equal(p.$('machine').value, 'superchip');
  assert.match(p.text('slot-info'), /Dec/);
  await p.click('load'); assert.match(p.note(), /was loaded/);
  assert.equal(p.$('machine').value, 'chip8', 'a moment brings the machine it was saved on');
  await p.run(3);
  assert.deepEqual(p.colour(120, 60), [...parts(COLOURS.Paper[0]), 255]);
});
test('without a place to keep things the page works and says so', async () => {
  const p = await openPage({ browser: null });
  assert.equal(p.shown('storage-note'), true);
  await p.card('Worm'); await p.click('save'); await p.click('load');
  assert.match(p.note(), /was loaded/);
});
test('a moment goes to a file and comes back, with its program', async () => {
  const p = await counting(); await p.click('tab-program');
  await p.click('save-file');
  assert.equal(p.downloads.at(-1).name, 'Counter.pemu');
  const bytes = await p.handed(), saved = Number(p.register('Frame'));
  await p.run(100); await p.open(bytes, 'Counter.pemu'); await p.run(6);
  assert.ok(Number(p.register('Frame')) < saved + 12);
  await p.click('go-home'); await p.card('Worm'); await p.open(bytes, 'x.pemu'); await p.run(1);
  assert.equal(p.$('name').textContent, 'Counter', 'it opens the program that the moment belongs to');
  const other = await openPage(); await other.open(bytes, 'x.pemu');
  assert.match(other.note(), /belongs to Counter\. Open that program first/);
  const next = await openPage({ browser: p.browser }); await next.open(bytes, 'x.pemu');
  assert.equal(next.note(), 'The saved moment was loaded.', 'also when nothing was running');
  bytes[bytes.length - 1] ^= 1; await p.open(bytes, 'x.pemu'); assert.match(p.note(), /damaged/);
});
test('the list of opened files: newest first, no doubles, and forgetting can be undone', async () => {
  const p = await openPage();
  const names = () => p.cards('recent-cards').map((card) => card.querySelector('b').textContent);
  for (const n of [1, 2, 3, 1]) { await p.open(rom(`LD V0, ${n}\nloop: JP loop`), `P${n}.ch8`); }
  assert.deepEqual(names(), ['P1', 'P3', 'P2']);
  await p.click(p.cards('recent-cards')[1].querySelector('.forget'));
  assert.deepEqual(names(), ['P1', 'P2']);
  await p.click('undo'); assert.deepEqual(names(), ['P1', 'P3', 'P2']);
  for (let n = 10; n < 25; n++) await p.open(rom(`LD V0, ${n}\nloop: JP loop`), `P${n}.ch8`);
  assert.equal(names().length, 12);
});
test('the machine can be changed, which starts the program again, and set back', async () => {
  const p = await counting(); await p.click('tab-program');
  await p.run(60); await p.set('machine', 'xochip');
  assert.match(p.note(), /started again with this setting/);
  assert.match(p.text('machine-about'), /64 KB/); assert.match(p.text('speed-text'), /^200 instructions in each frame, 12,000 a second/);
  await p.set('quirk-wraps', false); assert.equal(p.$('quirk-wraps').checked, false); assert.equal(p.$('machine').value, 'xochip');
  await p.set('quirk-waits', 'always'); assert.equal(p.$('quirk-waits').value, 'always');
  await p.click('usual'); assert.equal(p.$('machine').value, 'chip8');
  const again = await openPage({ browser: p.browser }); await again.card('Counter', 'recent-cards');
  assert.equal(again.$('machine').value, 'chip8');
});
test('the speed changes while the program runs, and is remembered', async () => {
  const p = await counting(); await p.click('tab-program');
  await p.set('speed', '0', 'input'); assert.match(p.text('speed-text'), /^1 instruction in/);
  const step = Number(p.register('Step')); await p.set('speed', '0'); await p.run(6);
  assert.ok(Number(p.register('Step')) - step <= 14);
  assert.ok(Number(p.register('Frame')) > 20, 'it does not start again');
  const again = await openPage({ browser: p.browser }); await again.card('Counter', 'recent-cards');
  assert.match(again.text('speed-text'), /^1 instruction in/);
});
test('registers that outlive the program are kept', async () => {
  const source = 'machine superchip\nLD V0, R\nADD V0, 1\nLD R, V0\nloop: JP loop';
  const p = await openPage(); await p.open(rom(source), 'Score.ch8'); await p.click('tab-debugger'); await p.run(6);
  assert.equal(p.register('V0'), '01');
  await p.click('restart'); await p.run(6); assert.equal(p.register('V0'), '02');
  const q = await openPage({ browser: p.browser }); await q.card('Score', 'recent-cards'); await q.click('tab-debugger'); await q.run(6);
  assert.equal(q.register('V0'), '03');
});
test('softening can be switched off, and a paused picture is always exact', async () => {
  // a dot that is there for three frames and away for three
  const source = 'LD I, dot\nloop: LD V1, DT\nSE V1, 0\nJP loop\nLD V1, 3\nLD DT, V1\nDRW V0, V0, 1\nJP loop\ndot: DB 0x80';
  const p = await openPage(); await p.open(rom(source), 'Flicker.ch8');
  const seen = async () => { const all = new Set(); for (let i = 0; i < 12; i++) { p.tick(1000 / 60); all.add(p.colour(0, 0).join()); } return all.size; };
  await p.run(12); assert.ok(await seen() > 2);
  await p.set('smooth', false); await p.run(2); assert.equal(await seen(), 2);
  await p.set('smooth', true); await p.run(4); await p.type('KeyP');
  assert.ok([0, 1].some((value) => p.colour(0, 0).join() === [...parts(COLOURS.Night[value]), 255].join()));
});
test('each disagreement between the machines can be set, and the program follows it', async () => {
  // SHR takes Vy on the original and Vx on the others
  const p = await openPage(); await p.open(rom('LD V1, 8\nLD V2, 4\nSHR V1, V2\nloop: JP loop')); await p.click('tab-debugger'); await p.run(3);
  assert.equal(p.register('V1'), '02');
  await p.set('quirk-shiftsInPlace', true); await p.run(3); assert.equal(p.register('V1'), '04');
  await p.click('undo'); await p.run(3); assert.equal(p.register('V1'), '02'); assert.equal(p.$('quirk-shiftsInPlace').checked, false);
  await p.set('machine', 'superchip'); assert.equal(p.$('quirk-waits').value, 'never'); assert.equal(p.$('quirk-shiftsInPlace').checked, true);
});
test('a slot shows its picture', async () => {
  const p = await openPage(); await p.open(rom('LD F, V0\nDRW V0, V0, 5\nloop: JP loop')); await p.run(3);
  const [one, two] = p.$('slots').querySelectorAll('canvas');
  await p.click('save');
  assert.deepEqual(p.colour(0, 0, one), [...parts(COLOURS.Night[1]), 255]);
  assert.equal(p.colour(0, 0, two)[3], 0);
  await p.click('go-home'); await p.card('Worm'); assert.equal(p.colour(0, 0, one)[3], 0);
});
test('what a program is about is told, also when it is a file', async () => {
  const p = await openPage(); await p.card('Worm'); assert.ok(p.text('about').length > 10);
  await p.open(rom(COUNTER)); assert.equal(p.shown('about'), false);
});
test('keys that are held when another program opens do not reach it', async () => {
  const p = await openPage(); await p.open(rom(COUNTER)); p.down('KeyW'); await p.run(2);
  await p.open(rom('loop: JP loop'), 'B.ch8'); await p.run(2);
  assert.equal(p.$('pad').querySelector('.held'), null);
  p.down('KeyV'); await p.run(2); assert.deepEqual([...p.$('pad').querySelectorAll('.held b')].map((b) => b.textContent), ['F']);
});
