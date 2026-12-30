import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { assemble, DIRECTIVES, INSTRUCTIONS } from '../src/chip8/assembler.js';
import { COUNTER, counting, openPage, rom } from './helpers-page.js';

const at = (p, address) => [...p.$('listing').querySelectorAll('button')].find((row) => row.dataset.at === String(address));

test('the debugger steps on and back, by instructions and by frames', async () => {
  const p = await counting();
  await p.click('step'); const time = Number(p.register('Step'));
  await p.type('F10'); assert.equal(Number(p.register('Step')), time + 1);
  await p.type('F9'); await p.click('step-back'); assert.equal(Number(p.register('Step')), time - 1);
  const frame = Number(p.register('Frame'));
  await p.click('frame-on'); assert.equal(Number(p.register('Frame')), frame + 1);
  await p.type('Comma'); await p.type('Comma'); assert.equal(Number(p.register('Frame')), frame - 1);
  await p.type('Period'); assert.equal(Number(p.register('Frame')), frame);
  assert.equal(p.text('state'), 'Paused');
});
test('the list follows the program and marks where it is', async () => {
  const p = await counting(); await p.click('step');
  const now = p.$('listing').querySelector('.now');
  assert.equal(now.textContent.slice(0, 4), p.register('PC'));
  assert.equal(p.listed().length, 15);
});
test('a click on a line makes a breakpoint, and the program stops there', async () => {
  const p = await counting(); await p.click('step');
  p.$('list-at').value = '20C'; p.$('list-at').dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Enter' })); await p.settle();
  assert.equal(p.listed()[0].slice(0, 4), '020C');
  assert.equal(p.$('follow').getAttribute('aria-pressed'), 'false');
  await p.click('point-back'); assert.match(p.note(), /no breakpoint yet/);
  await p.click(at(p, 0x20c)); assert.match(at(p, 0x20c).className, /stop/);
  await p.click('pause'); await p.run(10);
  assert.equal(p.text('state'), 'Stopped at a breakpoint'); assert.equal(p.register('PC'), '020C');
  const count = p.register('V0');
  await p.click('pause'); await p.run(10); assert.notEqual(p.register('V0'), count);
  await p.click('point-back'); assert.equal(p.register('V0'), count);
  await p.click(at(p, 0x20c)); await p.click('pause'); await p.run(10); assert.equal(p.text('state'), '');
});
test('over and out treat a subroutine as one step', async () => {
  const p = await openPage();
  await p.open(rom('CALL sub\nLD V1, 1\nloop: JP loop\nsub: LD V0, 1\nLD V0, 2\nRET')); await p.click('tab-debugger'); await p.click('restart');
  await p.click('step'); while (Number(p.register('Step')) > 0) await p.click('step-back');
  await p.type('F8'); assert.deepEqual([p.register('PC'), p.register('V0')], ['0202', '02']);
  await p.click('step-back'); assert.equal(p.register('PC'), '020A');
  assert.equal(p.register('Calls'), '1');
  await p.click('step-out'); assert.equal(p.register('PC'), '0202');
});
test('a register can be changed by hand, and going back still works', async () => {
  const p = await counting(); await p.click('step');
  const input = [...p.document.querySelectorAll('#registers input')][9];
  input.value = 'ab'; input.dispatchEvent(new p.window.Event('change')); await p.settle();
  assert.equal(p.register('V9'), 'AB');
  input.value = 'zz'; input.dispatchEvent(new p.window.Event('change')); await p.settle(); assert.equal(p.register('V9'), 'AB');
  await p.click('step'); assert.equal(p.register('V9'), 'AB');
  await p.click('step-back'); assert.equal(p.register('V9'), 'AB');
  await p.click('step-back'); assert.equal(p.register('V9'), '00');
  const [pc] = p.document.querySelectorAll('#values input');
  pc.value = 'FFFF'; pc.dispatchEvent(new p.window.Event('change')); await p.settle(); assert.equal(p.register('PC'), '0FFF');
  await p.click('step'); await p.run(2); assert.match(p.text('state'), /past the end/);
});
test('the values go on while the program runs', async () => {
  const p = await counting(), frame = () => Number([...p.document.querySelectorAll('.value')].find((row) => row.firstChild.textContent === 'Frame').lastChild.textContent);
  const before = frame(); await p.run(30); assert.ok(frame() >= before + 24);
});
test('values can only be changed while the program is paused', async () => {
  const p = await counting(); await p.run(6);
  assert.equal(p.document.querySelector('#registers input').disabled, true);
  await p.click('step'); assert.equal(p.document.querySelector('#registers input').disabled, false);
});
test('the memory is shown at I or at any place, also by name', async () => {
  const p = await openPage(); await p.card('Weave'); await p.click('tab-debugger'); await p.click('step');
  const go = async (id, text) => { p.$(id).value = text; p.$(id).dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Enter' })); await p.settle(); };
  await go('memory-at', '0x200'); assert.match(p.$('dump').textContent, /^0200 {2}00 E0 60 00/);
  await go('memory-at', '5000'); assert.match(p.$('dump').textContent, /^0F80/, 'the last part of the memory');
  await go('list-at', 'left'); assert.match(p.$('listing').textContent, /^left:/);
  assert.match(p.listed().join(), /DRW|DW|JP/);
  await go('list-at', 'nonsense'); assert.match(p.$('listing').textContent, /^left:/);
  await p.click('follow'); assert.ok(p.$('listing').querySelector('.now'));
  assert.equal(p.register('V0'), p.register('V0')); assert.match(p.$('registers').textContent, /V0 x/);
});

test('a program can be written, mistakes are told, and it runs', async () => {
  const p = await openPage(); await p.click('tab-editor');
  assert.match(p.text('built'), /ready to run/);
  await p.write('CLS\n LD V0, 999\n JP nowhere');
  assert.equal(p.text('built'), '2 mistakes');
  assert.match(p.text('mistakes'), /Line 2: 999 does not fit.*Line 3: There is nothing called nowhere/);
  assert.equal(p.$('run').disabled, true);
  await p.click(p.$('mistakes').querySelectorAll('button')[1]);
  assert.equal(p.$('source').value.slice(p.$('source').selectionStart, p.$('source').selectionEnd), ' JP nowhere');
  await p.write('machine xochip\nspeed 77\nscore = V5\nbegin: LD score, 7\nloop: JP loop');
  await p.set('title', 'Mine'); await p.click('run'); await p.run(3);
  assert.equal(p.$('name').textContent, 'Mine'); assert.equal(p.$('machine').value, 'xochip'); assert.match(p.$('speed-text').textContent, /^77 /);
  await p.click('tab-debugger'); await p.click('step');
  assert.match(p.$('registers').textContent, /V5 score/); assert.equal(p.register('V5'), '07');
  await p.click('tab-editor'); await p.run(1);
  assert.equal(p.$('here').hidden, false); assert.equal(p.$('here').style.top, `${10 + 4 * 20}px`);
  await p.write('CLS'); await p.run(1); assert.equal(p.$('here').hidden, true, 'the text is another one now');
});
test('Ctrl and Enter runs the text, and Tab indents it', async () => {
  const p = await openPage(); await p.click('tab-editor');
  await p.write('CLS'); const box = p.$('source'); box.focus(); box.setSelectionRange(0, 0);
  box.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Tab', cancelable: true }));
  assert.equal(box.value, '     CLS');
  box.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, cancelable: true })); await p.settle();
  assert.equal(p.shown('player'), true);
});
test('programs open in the editor: the own ones as written, others turned back into text', async () => {
  const p = await openPage(); await p.card('Worm'); await p.click('to-editor');
  assert.match(p.$('source').value, /^; WORM/); assert.equal(p.$('title').value, 'Worm'); assert.equal(p.note(), '');
  await p.open(rom(COUNTER)); await p.click('tab-program'); await p.click('to-editor');
  assert.deepEqual([...assemble(p.$('source').value).bytes], [...rom(COUNTER)]);
  assert.match(p.note(), /was replaced/); await p.click('undo'); assert.match(p.$('source').value, /^; WORM/);
  await p.click('new-text'); assert.match(p.$('source').value, /^; What it does/);
});
test('source text opens in the editor and is saved from there', async () => {
  const p = await openPage(); await p.open(new TextEncoder().encode('CLS\nloop: JP loop'), 'My: one.asm');
  assert.equal(p.shown('editor'), true); assert.equal(p.$('title').value, 'My: one');
  await p.click('export-text'); assert.equal(p.downloads.at(-1).name, 'My- one.asm'); assert.equal(await p.handed('readAsText'), 'CLS\nloop: JP loop');
  await p.click('export-program'); assert.equal(p.downloads.at(-1).name, 'My- one.ch8'); assert.deepEqual([...await p.handed()], [0x00, 0xe0, 0x12, 0x02]);
});

test('the guide tells the truth about the editor', () => {
  const guide = fs.readFileSync(new URL('../src/app/guide.html', import.meta.url), 'utf8');
  const example = /<pre>([^]*?)<\/pre>/.exec(guide)[1];
  assert.deepEqual(assemble(example).errors, []);
  const tables = [...guide.matchAll(/<tr><td>(.*?)<\/td>/g)].map(([, words]) => words).join(' ');
  for (const word of [...INSTRUCTIONS, ...DIRECTIVES]) if (word !== 'SYS') assert.match(tables, new RegExp(`\\b${word}\\b`), word);
  const forms = [...guide.matchAll(/<tr><td>(.*?)<\/td>/g)].flatMap(([, words]) => words.split('<br>')).filter((form) => /[ ,]/.test(form) && !/^(\w+ )+\w+$/.test(form));
  for (const form of forms) assert.deepEqual(assemble(`machine xochip\nplace = 0x300\nx = 5\n${form.replaceAll('Vx', 'V1').replaceAll('Vy', 'V2')}`).errors, [], form);
});
test('every side has its own tab', async () => {
  const p = await openPage();
  for (const tab of ['debugger', 'editor', 'guide', 'program']) {
    await p.click(`tab-${tab}`);
    for (const other of ['debugger', 'editor', 'guide', 'program']) assert.equal(p.shown(other), other === tab);
    assert.equal(p.$(`tab-${tab}`).getAttribute('aria-selected'), 'true');
  }
});

test('the debugger shows the sprite at I, or another one, large', async () => {
  const p = await openPage(); await p.open(rom('LD I, shape\nloop: JP loop\nshape: DB %#......#, %.#......')); await p.click('tab-debugger'); await p.run(3); await p.click('step');
  const dots = () => [[0, 0], [1, 0], [7, 0], [1, 1], [2, 1]].map(([x, y]) => p.colour(x, y, p.$('tile'))[3] > 0);
  assert.deepEqual(dots(), [true, false, true, true, false]);
  p.$('memory-at').value = '200'; p.$('memory-at').dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Enter' })); await p.settle(); // A2 04
  assert.deepEqual(dots(), [true, false, false, false, false]);
  await p.click('follow-i'); assert.deepEqual(dots(), [true, false, true, true, false]);
});
test('the list can be scrolled, and stays there until it should follow again', async () => {
  const p = await counting(); await p.click('step');
  const top = p.listed()[0];
  p.$('listing').dispatchEvent(new p.window.WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true })); await p.settle();
  assert.notEqual(p.listed()[0], top); const there = p.listed()[0];
  await p.click('step'); assert.equal(p.listed()[0], there);
  await p.click('follow'); assert.ok(p.$('listing').querySelector('.now'));
});
test('what the last step has changed is marked', async () => {
  const p = await openPage(); await p.open(rom('LD V1, 5\nLD V2, 6\nloop: JP loop')); await p.click('tab-debugger'); await p.click('restart'); await p.click('step');
  while (Number(p.register('Step')) > 0) await p.click('step-back');
  const marked = () => [...p.document.querySelectorAll('#registers .new')].map((row) => row.textContent.slice(0, 2));
  await p.click('step'); assert.deepEqual(marked(), ['V1']);
  await p.click('step'); assert.deepEqual(marked(), ['V2']);
});
test('breakpoints stay when the program starts again', async () => {
  const p = await counting(); await p.click('step');
  await p.click(p.$('listing').querySelector('.now')); await p.click('restart');
  await p.run(20); assert.equal(p.text('state'), 'Stopped at a breakpoint');
});
test('lines are numbered, and those with a mistake are marked', async () => {
  const p = await openPage(); await p.click('tab-editor'); await p.write('CLS\nnonsense\nCLS');
  assert.equal(p.$('lines').textContent, '1\n2\n3\n'); assert.deepEqual([...p.$('lines').querySelectorAll('b')].map((b) => b.textContent.trim()), ['2']);
  await p.write('CLS'); assert.equal(p.$('lines').textContent, '1\n');
});
