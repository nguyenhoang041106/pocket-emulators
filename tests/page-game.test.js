import assert from 'node:assert/strict';
import test from 'node:test';
import { SHADES } from '../src/app/lcd.js';
import { parts } from '../src/app/picture.js';
import { pack } from '../src/shared/moment.js';
import { COUNTER, colours, openPage, rom, shades, tone } from './helpers-page.js';

const grass = (shade) => [...parts(SHADES.Grass[0][shade]), 255];
const BLUE = [0, 0, 255, 255], RED = [255, 0, 0, 255];
const started = async (options, file = shades(), name = 'Shades.gb') => { const p = await openPage(options); await p.open(file, name); await p.run(6); return p; };
const middle = (p, canvas) => p.colour(80, 72, canvas);
const slotPicture = (p, number) => p.$('slots').children[number - 1].querySelector('canvas');

// Playing

test('a game opens, and only what belongs to a Game Boy is shown', async () => {
  const p = await started();
  assert.equal(p.text('name'), 'Shades');
  assert.match(p.text('about'), /first Game Boy.*32 KB/i);
  assert.equal(p.document.title, 'Shades, Pocket emulators');
  assert.deepEqual([p.$('screen').width, p.$('screen').height], [160, 144]);
  assert.deepEqual([p.colour(0, 0), p.colour(159, 143)], [grass(0), grass(0)]);
  for (const id of ['joypad', 'shades', 'save-out', 'save-in', 'pause', 'fast', 'restart', 'save', 'load', 'volume']) assert.equal(p.shown(id), true, id);
  for (const id of ['pad', 'machine', 'speed', 'quirks', 'to-editor', 'colours', 'smooth', 'tone', 'model', 'warnings']) assert.equal(p.shown(id), false, id);
  await p.open(rom(COUNTER)); await p.run(5);
  assert.deepEqual([p.$('screen').width, p.$('screen').height], [128, 64]);
  await p.click('tab-program');
  for (const id of ['pad', 'rewind', 'machine', 'speed', 'to-editor', 'colours', 'smooth']) assert.equal(p.shown(id), true, id);
  for (const id of ['joypad', 'shades', 'save-out', 'model']) assert.equal(p.shown(id), false, id);
  await p.click('undo'); await p.run(5);
  assert.equal(p.text('name'), 'Shades');
  assert.deepEqual(middle(p), grass(0));
});
test('the picture is as large as it can be with equal dots', async () => {
  const p = await started({ width: 700, height: 500 });
  assert.deepEqual([p.$('screen').style.width, p.$('screen').style.height], ['480px', '432px']);
});
test('the keyboard and the buttons on the page both reach the game', async () => {
  const p = await started();
  assert.equal(p.document.activeElement, p.$('screen'));
  p.down('ArrowRight'); await p.run(3); assert.deepEqual(middle(p), grass(2));
  assert.equal(p.$('joypad').querySelector('.right').classList.contains('held'), true);
  p.down('ArrowLeft'); await p.run(3); assert.deepEqual(middle(p), grass(0), 'the later one of two directions counts');
  p.up('ArrowLeft'); await p.run(3); assert.deepEqual(middle(p), grass(2));
  p.up('ArrowRight'); await p.run(3); assert.deepEqual(middle(p), grass(0));
  await p.type('KeyX'); assert.deepEqual(middle(p), grass(3));
  await p.type('KeyZ'); assert.deepEqual(middle(p), grass(1));
  const a = p.$('joypad').querySelector('.a');
  p.pointer(a, 'down'); await p.run(3); p.pointer(a, 'up'); await p.run(3);
  assert.deepEqual(middle(p), grass(3));
  assert.equal(a.classList.contains('held'), false);
  p.down('ArrowRight'); p.window.dispatchEvent(new p.window.Event('blur')); await p.run(3);
  assert.deepEqual(middle(p), grass(3), 'nothing stays held');
});
test('pause, fast and restart', async () => {
  const p = await started();
  await p.type('KeyX');
  await p.click('pause'); assert.equal(p.text('state'), 'Paused');
  p.down('KeyZ'); await p.run(5); p.up('KeyZ'); assert.deepEqual(middle(p), grass(3), 'it stands still');
  await p.type('KeyP'); assert.equal(p.text('state'), '');
  p.down('KeyG'); await p.run(2); assert.match(p.text('state'), /eight/i); p.up('KeyG');
  await p.click('restart'); assert.match(p.note(), /started again/);
  await p.run(5); assert.deepEqual(middle(p), grass(3), 'the cartridge keeps what it has');
  await p.type('KeyZ'); await p.click('undo'); await p.run(5);
  assert.deepEqual(middle(p), grass(3));
});
test('a game goes back in time, together with what is on its cartridge, and goes on from there', async () => {
  const p = await started();
  assert.equal(p.shown('rewind'), true);
  await p.type('KeyX'); await p.run(30);
  await p.type('KeyZ'); await p.run(30); assert.deepEqual(middle(p), grass(1));
  p.down('Backspace'); await p.run(20); assert.equal(p.text('state'), 'Going back'); assert.deepEqual(middle(p), grass(3));
  p.up('Backspace'); await p.run(20); assert.equal(p.text('state'), ''); assert.deepEqual(middle(p), grass(3), 'the later button is forgotten');
  await p.click('pause');
  p.pointer('rewind', 'down'); await p.run(200); assert.match(p.text('state'), /as far back/); assert.deepEqual(middle(p), grass(0)); p.pointer('rewind', 'up');
  await p.run(1); assert.equal(p.text('state'), 'Paused');
  await p.click('pause'); await p.run(70);
  const q = await openPage({ browser: p.browser }); await q.card('Shades', 'recent-cards'); await q.run(5);
  assert.deepEqual(middle(q), grass(0), 'the browser has kept that as well');
});
test('a moment that was loaded is where going back ends', async () => {
  const p = await started();
  await p.type('KeyX'); await p.run(20); await p.type('KeyK');
  await p.type('KeyZ'); await p.run(20); await p.type('KeyL'); await p.run(20);
  p.down('Backspace'); await p.run(60); assert.match(p.text('state'), /as far back/);
  assert.deepEqual(middle(p), grass(3));
});
test('going back is silent', async () => {
  const p = await openPage(); await p.open(tone(), 'Tone.gb'); p.down('KeyM'); p.up('KeyM'); await p.run(20);
  p.down('Backspace'); await p.run(2);
  const { length } = p.audio.heard;
  await p.run(10); assert.equal(p.audio.heard.length, length);
  p.up('Backspace'); await p.run(5); assert.ok(p.audio.heard.length > length);
});
test('a game that runs into nonsense says so', async () => {
  const p = await started();
  p.down('Enter'); await p.run(5);
  assert.match(p.text('state'), /D3.*no instruction/);
  assert.equal(p.$('state').className, 'warning');
  assert.equal(p.$('pause').disabled, true);
  p.up('Enter');
  await p.click('restart'); await p.run(3);
  assert.deepEqual([p.text('state'), p.$('pause').disabled], ['', false]);
});
test('files that cannot be used say why, and the game that runs stays', async () => {
  const p = await started();
  await p.open(Uint8Array.of(1, 2), 'x.gb'); assert.match(p.note(), /too small/);
  await p.open(shades({ type: 0x22 }), 'tilt.gbc'); assert.match(p.note(), /MBC7/);
  await p.open(new Uint8Array(9_000_000), 'big.gb'); assert.match(p.note(), /too large/);
  assert.equal(p.text('name'), 'Shades');
  await p.open(shades({ title: 'BAD', bytes: { 0x014d: 0 } }), 'Bad.gb');
  assert.match(p.text('warnings'), /checksum/);
});

// The machine and its colours

test('a game for both machines runs on the Color, or on the first Game Boy if wanted', async () => {
  const p = await started({}, colours(), 'Colours.gbc');
  assert.deepEqual(middle(p), BLUE);
  assert.deepEqual(['model', 'tone', 'shades', 'save-out'].map(p.shown), [true, true, false, false]);
  p.down('KeyX'); await p.run(3); assert.deepEqual(middle(p), RED); p.up('KeyX');
  await p.set('tone', 'Soft'); await p.run(3);
  assert.notDeepEqual(middle(p), BLUE);
  await p.set('model', 'first'); await p.run(5);
  assert.match(p.note(), /started again/);
  assert.deepEqual(middle(p), grass(0));
  assert.deepEqual(['tone', 'shades'].map(p.shown), [false, true]);
  await p.set('shades', 'Grey'); await p.run(1);
  assert.deepEqual(middle(p), [255, 255, 255, 255]);
  const again = await openPage({ browser: p.browser });
  await again.open(colours(), 'Colours.gbc'); await again.run(5);
  assert.deepEqual([again.$('model').value, again.$('shades').value, again.$('tone').value], ['first', 'Grey', 'Soft']);
  assert.deepEqual(middle(again), [255, 255, 255, 255]);
});
test('a game for the Color only has no choice', async () => {
  const p = await started({}, colours({ bytes: { 0x0143: 0xc0 } }), 'Only.gbc');
  assert.deepEqual(middle(p), BLUE);
  assert.equal(p.shown('model'), false);
  assert.match(p.text('about'), /only for the Game Boy Color/i);
});
test('new colours reach a paused picture and the slots', async () => {
  const p = await started();
  await p.type('KeyX'); await p.click('save'); await p.click('pause');
  await p.set('shades', 'Grey'); await p.run(1);
  assert.deepEqual(middle(p), [0, 0, 0, 255]);
  assert.deepEqual(middle(p, slotPicture(p, 1)), [0, 0, 0, 255]);
});

// Sound

test('the tone of a game comes without gaps, for the ear it is meant for', async () => {
  const p = await started({}, tone(), 'Tone.gb');
  p.down('KeyO'); await p.run(60);
  const { heard, gains } = p.audio;
  assert.ok(heard.length > 50);
  for (let i = 1; i < heard.length; i++) assert.ok(Math.abs(heard[i].when - heard[i - 1].when - heard[i - 1].duration) < 1e-6, `gap at ${i}`);
  const loudest = (samples) => samples.reduce((most, one) => Math.max(most, Math.abs(one)), 0);
  assert.equal(loudest(heard.at(-1).samples), 0);
  assert.ok(loudest(heard.at(-1).right) > 0.05);
  await p.type('KeyM'); assert.equal(gains[0].gain.value, 0); await p.type('KeyM');
  const { length } = heard;
  p.down('KeyG'); await p.run(20); p.up('KeyG');
  assert.equal(heard.length, length + 1, 'the end of the tone, and then nothing while it runs fast');
  assert.ok(Math.abs(heard.at(-1).right.at(-1)) < 0.01);
  await p.run(10); assert.ok(heard.length > length + 8);
  const before = heard.length; await p.click('pause'); await p.run(10);
  assert.equal(heard.length, before + 1);
});
test('the sound keeps the same distance to the picture for a long time', async () => {
  const p = await started({}, tone(), 'Tone.gb');
  p.down('KeyO');
  for (let i = 0; i < 1200; i++) p.tick(1000 / 60 * (1 + 0.003)); // a clock that is a little fast
  await p.settle();
  const { heard, currentTime } = p.audio, last = heard.at(-1);
  assert.ok(Math.abs(last.when + last.duration - currentTime - 0.0667) < 0.02, `${last.when + last.duration - currentTime}`);
});

// What the cartridge keeps

test('what the game saves on its cartridge is there on the next visit', async () => {
  const p = await started();
  await p.type('KeyX'); await p.run(120);
  assert.deepEqual(middle(await started({ browser: p.browser })), grass(3));
  assert.deepEqual(middle(await started({ browser: p.browser }, shades({ title: 'OTHER' }))), grass(0), 'another game has its own');
});
test('also when the page is closed, hidden, or used for something else right after', async () => {
  const ways = {
    closed: (p) => p.leave(),
    hidden: (p) => {
      Object.defineProperty(p.document, 'visibilityState', { configurable: true, value: 'hidden' });
      p.document.dispatchEvent(new p.window.Event('visibilitychange'));
    },
    'another game': (p) => p.open(shades({ title: 'OTHER' }), 'Other.gb'),
    'a program': (p) => p.open(rom(COUNTER)),
  };
  for (const [how, leave] of Object.entries(ways)) {
    const p = await started();
    await p.type('KeyX'); await leave(p); await p.settle();
    assert.deepEqual(middle(await started({ browser: p.browser })), grass(3), how);
  }
});
test('the same file opened once more goes on with what the cartridge has', async () => {
  const p = await started();
  await p.type('KeyX'); await p.open(shades(), 'Shades.gb'); await p.run(5);
  assert.deepEqual(middle(p), grass(3));
});
test('after going back to an older run its save is kept again', async () => {
  const p = await started();
  await p.type('KeyX'); await p.click('restart'); await p.type('KeyZ'); await p.run(120);
  await p.click('undo'); await p.run(120);
  assert.deepEqual(middle(await started({ browser: p.browser })), grass(3));
});
test('the save goes to a file for other emulators, and comes back from one', async () => {
  const p = await started();
  await p.type('KeyX'); await p.click('save-out');
  assert.equal(p.downloads.at(-1).name, 'Shades.sav');
  const file = await p.handed();
  assert.deepEqual([file.length, file[0], file[1]], [8192, 3, 0]);
  await p.type('KeyZ');
  await p.open(file, 'Shades.sav'); await p.run(5);
  assert.match(p.note(), /started again/);
  assert.deepEqual(middle(p), grass(3));
  await p.click('undo'); await p.run(5); assert.deepEqual(middle(p), grass(1));
  await p.click('save-in'); await p.open(file, 'anything.bin'); await p.run(120); // picked with the button for saves
  assert.deepEqual(middle(p), grass(3));
  assert.deepEqual(middle(await started({ browser: p.browser })), grass(3), 'it is kept as well');
  await p.open(file.slice(0, 100), 'Shades.sav'); assert.match(p.note(), /too small/);
  await p.open(tone(), 'Tone.gb'); await p.open(file, 'Shades.sav'); assert.match(p.note(), /does not save anything/);
  const empty = await openPage(); await empty.open(file, 'Shades.sav'); assert.match(empty.note(), /open the game/i);
  await empty.open(rom(COUNTER)); await empty.open(file, 'Shades.sav'); assert.match(empty.note(), /open the game/i);
});
test('the clock of a cartridge goes on while the page is closed', async () => {
  const file = shades({ type: 0x10 }), time = 1_000_000_000_000;
  const p = await started({ time }, file); await p.type('KeyX'); await p.leave();
  const later = await started({ browser: p.browser, time: time + 3 * 3600_000 }, file);
  await later.click('save-out');
  const save = await later.handed();
  assert.equal(save[8192 + 8], 3, 'hours');
});

// Saved moments

test('a moment is saved in a slot, loaded, and undone', async () => {
  const p = await started();
  await p.type('KeyX');
  p.down('Digit2'); assert.match(p.text('slot-info'), /Slot 2: empty/);
  await p.type('KeyK'); assert.match(p.note(), /Saved in slot 2/);
  assert.deepEqual([slotPicture(p, 2).width, slotPicture(p, 2).height], [160, 144]);
  assert.deepEqual(middle(p, slotPicture(p, 2)), grass(3));
  await p.type('KeyZ'); assert.deepEqual(middle(p), grass(1));
  await p.click('load'); await p.run(3);
  assert.match(p.note(), /Slot 2 was loaded.*save on its cartridge/);
  assert.deepEqual(middle(p), grass(3));
  await p.click('undo'); await p.run(3); assert.deepEqual(middle(p), grass(1));
  await p.type('KeyX'); await p.click('load'); await p.run(3);
  assert.equal(p.note(), 'Slot 2 was loaded.', 'the save is the same');
  await p.run(120);
  const later = await started({ browser: p.browser });
  assert.deepEqual([later.$('load').disabled, middle(later), middle(later, slotPicture(later, 2))], [true, grass(3), grass(3)]);
});
test('a moment brings its machine along', async () => {
  const p = await started({}, colours(), 'Colours.gbc');
  await p.click('save'); await p.set('model', 'first'); await p.run(5);
  assert.deepEqual(middle(p), grass(0));
  assert.deepEqual(middle(p, slotPicture(p, 1)), BLUE);
  await p.click('load'); await p.run(3);
  assert.deepEqual([middle(p), p.$('model').value], [BLUE, 'color']);
});
test('a moment goes to a file and comes back, with its game if the page knows it', async () => {
  const p = await started();
  await p.type('KeyX'); await p.click('save-file');
  assert.equal(p.downloads.at(-1).name, 'Shades.pemu');
  const file = await p.handed();
  await p.type('KeyZ'); await p.open(rom(COUNTER)); await p.run(2);
  await p.drop(file, 'Shades.pemu'); await p.run(3);
  assert.equal(p.text('name'), 'Shades'); assert.deepEqual(middle(p), grass(3));
  const other = await started({}, shades({ title: 'OTHER' }), 'Other.gb');
  await other.open(file, 'Shades.pemu'); assert.match(other.note(), /belongs to Shades/);
  file[2000] ^= 1; await p.open(file, 'Shades.pemu'); assert.match(p.note(), /damaged/);
});

// The list

test('games are in the list of opened files, with their last picture', async () => {
  const p = await started();
  await p.type('KeyX'); await p.click('go-home');
  const [card] = p.cards('recent-cards'), canvas = card.querySelector('canvas');
  assert.match(card.textContent, /Shades.*Game Boy/);
  assert.deepEqual([canvas.width, canvas.height], [160, 144]);
  assert.deepEqual(middle(p, canvas), grass(3));
  const later = await openPage({ browser: p.browser });
  assert.deepEqual(middle(later, later.cards('recent-cards')[0].querySelector('canvas')), grass(3));
  await later.card('Shades', 'recent-cards'); await later.run(5);
  assert.deepEqual([later.text('name'), middle(later)], ['Shades', grass(3)]);
});
test('forgetting a game can be undone, and a game that is not kept any more has to be opened again', async () => {
  const p = await started();
  await p.click('go-home');
  const forget = () => p.click(p.cards('recent-cards')[0].querySelector('.forget'));
  await forget(); assert.equal(p.cards('recent-cards').length, 0);
  await p.click('undo'); assert.equal(p.cards('recent-cards').length, 1);
  const later = await openPage({ browser: p.browser });
  await later.card('Shades', 'recent-cards'); await later.run(3);
  assert.equal(later.text('name'), 'Shades');

  const database = await new Promise((done) => { const request = p.browser.open('pocket-emulators'); request.onsuccess = () => done(request.result); });
  const keys = () => new Promise((done) => { const request = database.transaction('kept').objectStore('kept').getAllKeys(); request.onsuccess = () => done(request.result); });
  assert.ok((await keys()).some((key) => key.startsWith('rom/')));
  await forget(); assert.equal((await keys()).some((key) => key.startsWith('rom/')), false, 'its file is gone as well');
  const lost = await openPage({ browser: later.browser });
  assert.equal(lost.cards('recent-cards').length, 0);
});
test('the page for games works without a place to keep things', async () => {
  const p = await started({ browser: null });
  assert.equal(p.shown('storage-note'), true);
  await p.type('KeyX'); await p.click('save'); await p.type('KeyZ'); await p.click('load'); await p.run(3);
  assert.deepEqual(middle(p), grass(3));
});

// What the page shows around the game

test('after a click or a choice with the mouse the keys go to the game again', async () => {
  const p = await started(), { window } = p;
  const click = async (id, detail) => { p.$(id).focus(); p.$(id).dispatchEvent(new window.MouseEvent('click', { bubbles: true, detail })); await p.settle(); };
  await click('save', 1);
  assert.equal(p.document.activeElement, p.$('screen'));
  await click('save', 0);
  assert.equal(p.document.activeElement, p.$('save'), 'whoever works with the keyboard stays where they are');
  p.$('shades').focus();
  await p.set('shades', 'Grey');
  assert.equal(p.document.activeElement, p.$('screen'));
  await p.click('go-home'); await p.click('go-home');
  assert.equal(p.document.activeElement, p.$('screen'));
});
test('keys that the volume needs, and shortcuts of the browser, do not reach the game', async () => {
  const p = await started();
  p.$('volume').focus();
  p.down('ArrowRight'); await p.run(3);
  assert.deepEqual(middle(p), grass(0));
  p.$('screen').focus();
  for (const more of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
    assert.equal(p.down('KeyX', more).defaultPrevented, false); await p.run(3);
    assert.deepEqual(middle(p), grass(0));
  }
});
test('the sound can be switched off and on with the button', async () => {
  const p = await started({}, tone(), 'Tone.gb');
  p.down('KeyX'); await p.run(3);
  const volume = p.audio.gains[0].gain.value;
  assert.ok(volume > 0);
  await p.click('mute');
  assert.deepEqual([p.audio.gains[0].gain.value, p.$('mute').getAttribute('aria-pressed')], [0, 'true']);
  await p.click('mute');
  assert.deepEqual([p.audio.gains[0].gain.value, p.$('mute').getAttribute('aria-pressed')], [volume, 'false']);
});
test('what is chosen can be seen: colours, slot and tab', async () => {
  const p = await started();
  const swatch = () => [...p.$('shades-swatch').children].map((part) => part.style.background.match(/\d+/g).map(Number));
  assert.deepEqual(swatch(), [0, 1, 2, 3].map((shade) => grass(shade).slice(0, 3)));
  await p.set('shades', 'Grey');
  assert.deepEqual(swatch(), [0, 1, 2, 3].map((shade) => parts(SHADES.Grey[0][shade]).slice(0, 3)));
  const chosen = () => [...p.$('slots').children].map((button) => button.getAttribute('aria-pressed'));
  assert.deepEqual(chosen(), ['true', 'false', 'false', 'false']);
  await p.type('Digit4');
  assert.deepEqual(chosen(), ['false', 'false', 'false', 'true']);
  assert.equal(p.shown('no-program'), false);
  await p.click('tab-guide');
  assert.equal(p.document.body.dataset.tab, 'guide');
});
test('what the page says goes away by itself after a while', async () => {
  const p = await started();
  await p.type('KeyK');
  assert.match(p.note(), /Saved in slot 1/);
  for (let i = 0; i < 21; i++) p.tick(1000);
  await p.settle();
  assert.equal(p.note(), '');
});
test('the button for files opens the choice of a file, and a moment of another machine is refused', async (t) => {
  const p = await started();
  const asked = t.mock.method(p.window.HTMLInputElement.prototype, 'click', () => {});
  await p.click('open');
  assert.equal(asked.mock.callCount(), 1);
  assert.equal(asked.mock.calls[0].this, p.$('file'));
  await p.open(pack('Another machine', '12345678', {}), 'Moment.pemu');
  assert.match(p.note(), /not a saved moment of this page/);
});
