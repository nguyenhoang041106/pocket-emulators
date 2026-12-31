import assert from 'node:assert/strict';
import test from 'node:test';
import { COLOURS, parts } from '../src/app/picture.js';
import { PROGRAMS } from '../src/chip8/programs/index.js';
import { CARTRIDGES } from '../src/gameboy/programs/index.js';
import { COUNTER, counting, openPage, rom } from './helpers-page.js';

const night = (value) => [...parts(COLOURS.Night[value]), 255];

test('the page opens with its own programs on the shelf', async () => {
  const p = await openPage();
  assert.deepEqual(p.cards().map((card) => card.querySelector('b').textContent), [...CARTRIDGES, ...PROGRAMS].map(({ name }) => name));
  for (const id of ['player', 'note', 'recent', 'controls', 'go-home', 'storage-note']) assert.equal(p.shown(id), false, id);
  assert.match(p.text('program'), /No program is running/);
  for (const code of ['KeyP', 'KeyK', 'KeyL', 'F10', 'Backspace', 'Space']) { p.down(code); p.up(code); } // nothing to do them with
  await p.run(3);
});
for (const { name } of [...CARTRIDGES, ...PROGRAMS]) {
  test(`${name} plays when its card is clicked`, async () => {
    const p = await openPage();
    await p.card(name);
    await p.run(30);
    assert.equal(p.shown('player'), true);
    assert.equal(p.shown('home'), false);
    assert.equal(p.text('name'), name);
    assert.equal(p.document.title, `${name}, Pocket emulators`);
    assert.equal(p.document.activeElement, p.$('screen'), 'the keys go to the program');
    assert.doesNotMatch(p.text('state'), /stopped|ended/i);
  });
}
test('a card moves while the mouse is on it', async () => {
  const p = await openPage(), cards = p.cards();
  for (const card of [cards[0], cards[CARTRIDGES.length]]) {
    const canvas = card.querySelector('canvas');
    const picture = () => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.join();
    const still = picture();
    card.querySelector('button').dispatchEvent(new p.window.Event('pointerenter'));
    await p.run(30); assert.notEqual(picture(), still);
    card.querySelector('button').dispatchEvent(new p.window.Event('pointerleave'));
    await p.run(1); assert.equal(picture(), still);
  }
});
test('a file plays, and the picture is right', async () => {
  const p = await openPage();
  await p.open(rom('LD V0, 1\nLD F, V0\nLD V1, 0\nDRW V1, V1, 5\nhere2: JP here2'), 'One.ch8');
  await p.run(3);
  assert.equal(p.text('name'), 'One');
  assert.deepEqual(p.colour(4, 0), night(1)); // the 1 is ..#.
  assert.deepEqual(p.colour(0, 0), night(0));
  assert.equal(p.$('screen').style.width, '1024px');
});
test('a file can be dropped anywhere', async () => {
  const p = await openPage();
  assert.equal((await p.drop(rom(COUNTER), 'Dropped.ch8')).defaultPrevented, true);
  assert.equal(p.text('name'), 'Dropped');
  await p.drop(null);
  assert.deepEqual(p.errors, []);
});
test('files that cannot be used say why, and the program that runs stays', async () => {
  const p = await counting();
  await p.open(new Uint8Array(4), 'x.gb'); assert.match(p.note(), /Game Boy/);
  await p.open(new Uint8Array(), 'x.ch8'); assert.match(p.note(), /empty/);
  await p.open(new Uint8Array(60000), 'x.sc8'); assert.equal(p.text('name') || p.$('name').textContent, 'x', 'large programs are for the XO-CHIP');
  assert.equal(p.$('machine').value, 'xochip');
});
test('the keyboard and the keys on the page both reach the program', async () => {
  const p = await openPage();
  await p.open(rom('machine chip8\nagain: LD V0, K\nADD V1, 1\nLD V2, V0\nJP again'));
  await p.click('tab-debugger');
  await p.run(3);
  assert.match(p.text('state'), /waits for a key/);
  await p.type('KeyV'); assert.deepEqual([p.register('V1'), p.register('V2')], ['01', '0F']);
  await p.type('ArrowUp'); assert.equal(p.register('V2'), '05');
  const key = p.$('pad').children[3]; // C
  p.pointer(key, 'down'); await p.run(3); assert.match(key.className, /held/);
  p.pointer(key, 'up'); await p.run(3); assert.equal(p.register('V2'), '0C');
  assert.doesNotMatch(key.className, /held/);
});
test('keys are let go when the page loses the keyboard', async () => {
  const p = await counting();
  p.down('KeyW'); await p.run(2);
  assert.match(p.$('pad').children[5].className, /held/);
  p.window.dispatchEvent(new p.window.Event('blur')); await p.run(2);
  assert.doesNotMatch(p.$('pad').children[5].className, /held/);
});
test('keys the program asks for are bright', async () => {
  const p = await counting();
  assert.match(p.$('pad').children[5].className, /used/);
  assert.doesNotMatch(p.$('pad').children[0].className, /used/);
});
test('pause, go on, rewind and fast', async () => {
  const p = await counting(), frame = () => Number(p.register('Frame'));
  await p.type('KeyP');
  assert.equal(p.text('state'), 'Paused'); assert.equal(p.$('pause').textContent, 'Continue');
  const still = frame(); await p.run(10); assert.equal(frame(), still);
  await p.click('pause'); await p.run(10); assert.ok(frame() > still);
  const before = frame(); p.down('Backspace'); await p.run(5); assert.equal(p.text('state'), 'Going back');
  await p.run(100); assert.match(p.text('state'), /as far back/);
  p.up('Backspace'); await p.run(6); assert.ok(frame() < before);
  const slow = frame(); p.down('KeyG'); await p.run(10); p.up('KeyG'); assert.ok(frame() - slow >= 70);
  p.pointer('rewind', 'down'); await p.run(1); assert.equal(p.text('state'), 'Going back'); p.pointer('rewind', 'up');
  await p.run(1); assert.equal(p.text('state'), '');
});
test('restart begins again, and that can be undone', async () => {
  const p = await counting();
  await p.run(60); await p.click('restart'); await p.run(6);
  assert.ok(Number(p.register('Frame')) < 20);
  assert.match(p.note(), /started again/);
  await p.click('undo'); await p.run(6);
  assert.ok(Number(p.register('Frame')) > 60);
});
test('opening another program closes this one, and that can be undone', async () => {
  const p = await counting();
  await p.click('go-home');
  assert.equal(p.shown('player'), false);
  assert.equal(p.text('go-home'), 'Back to Counter');
  await p.card('Worm');
  assert.equal(p.note(), 'Counter was closed.');
  await p.click('undo');
  assert.equal(p.$('name').textContent, 'Counter');
});
test('the program waits while the shelf is shown', async () => {
  const p = await counting();
  await p.click('go-home'); await p.run(30);
  const frame = Number(p.register('Frame'));
  await p.click('go-home'); await p.run(6);
  const later = Number(p.register('Frame'));
  assert.ok(later > frame && later < frame + 14, `${frame} ${later}`);
  await p.type('KeyP'); await p.click('go-home'); await p.click('go-home'); await p.run(3);
  assert.equal(p.text('state'), 'Paused', 'it does not go on by itself if it was paused');
});
test('a program that stops tells why', async () => {
  const p = await openPage();
  await p.open(Uint8Array.from([0x60, 0x01, 0x80, 0x08])); await p.run(3);
  assert.match(p.text('state'), /8008/);
  assert.equal(p.$('state').className, 'warning');
  assert.equal(p.$('pause').disabled, true);
});
test('sound comes without gaps, stops, and can be made quiet', async () => {
  const p = await openPage();
  await p.open(rom(COUNTER)); await p.run(3);
  assert.equal(p.audio, undefined, 'a browser allows no sound before the person has done something');
  p.down('KeyW'); await p.run(30); p.up('KeyW');
  const { heard, gains } = p.audio;
  assert.ok(heard.length >= 27 && heard.length <= 31, `${heard.length}`);
  for (let i = 1; i < heard.length; i++) assert.ok(Math.abs(heard[i].when - heard[i - 1].when - 1 / 60) < 1e-9, `${i}`);
  assert.ok(heard[0].when > 0 && heard[0].samples.some((one) => one > 0.5));
  await p.run(20); const { length } = heard; await p.run(20); assert.equal(heard.length, length);
  assert.equal(gains[0].gain.value, 0.25);
  await p.type('KeyM'); assert.equal(gains[0].gain.value, 0); assert.equal(p.$('mute').getAttribute('aria-pressed'), 'true');
  await p.set('volume', '100', 'input'); assert.equal(gains[0].gain.value, 1);
});
test('a note fades when the program is paused', async () => {
  const p = await openPage();
  await p.open(rom(COUNTER));
  p.down('KeyW'); await p.run(10); const { length } = p.audio.heard;
  p.down('KeyP'); await p.run(5);
  assert.equal(p.audio.heard.length, length + 1);
  assert.equal(p.audio.heard.at(-1).samples.at(-1), 0);
});
test('keys stay with a field that is being written in', async () => {
  const p = await counting(), before = p.$('state').textContent;
  p.$('list-at').focus();
  assert.equal(p.down('KeyP').defaultPrevented, false);
  await p.run(1); assert.equal(p.$('state').textContent, before);
  assert.equal(p.down('F10').defaultPrevented, true); await p.run(1); assert.equal(p.text('state'), 'Paused');
  p.$('pause').focus(); assert.equal(p.down('Space').defaultPrevented, false, 'it presses the button');
  p.$('screen').focus(); assert.equal(p.down('KeyR', { ctrlKey: true }).defaultPrevented, false, 'the browser keeps its own keys');
});
