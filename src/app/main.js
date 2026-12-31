import { CartridgeError } from '../gameboy/cartridge/load.js';
import { BatteryError } from '../gameboy/cartridge/battery.js';
import { about, MomentError } from '../shared/moment.js';
import { createDebugger } from './debugger.js';
import { download, FileError, fileName, kindOf, readBytes, withoutEnding } from './files.js';
import { createGames } from './games.js';
import { createNote } from './note.js';
import { $, make, press, tell } from './page.js';
import { COLOURS, fitScreen } from './picture.js';
import { createPrograms } from './programs.js';
import { fillShelf } from './shelf.js';
import { Sound } from './sound.js';
import { createStore } from './store.js';

const SLOTS = [1, 2, 3, 4];
const LOOK = 100; // milliseconds between two looks into a machine that runs
const RECENT = 12; // programs from files that are remembered

const kept = createStore(() => window.indexedDB);
const note = createNote();
const sound = new Sound(() => new (window.AudioContext ?? window.webkitAudioContext)());

/**
 * What is played: { kind, program, settings, player } and more that only its kind
 * knows. Opening, restarting and loading make a new session, so the old one can
 * be brought back.
 */
let session = null, sessions = 0, opening = 0;
let recent = []; // what was opened from files: { kind, crc, name } and what its card needs
let slot = 1, moments = {}; // the saved moments of this program, by slot
let looks = { colours: 'Night', smooth: true, volume: 50, muted: false };
let isStale = true; // whether the picture on the page has to be drawn again, whatever the machine does

async function watched(action) {
  const result = await action;
  $('storage-note').hidden = kept.lasting;
  return result;
}
/** What the browser keeps. If it keeps nothing the page says so. */
const store = { get: (key) => watched(kept.get(key)), put: (key, value) => watched(kept.put(key, value)), remove: (key) => watched(kept.remove(key)) };

/** What the two sides of the page, CHIP-8 and Game Boy, need from it. */
const desk = {
  note, sound, store, replace, whileHeld, remember, showTab, showSlots,
  get session() { return session; },
  get looks() { return looks; },
  get recent() { return recent; },
  redraw() { isStale = true; },
  /** For work that takes a while: gives a function that tells whether something else was opened since. */
  claim() { const mine = ++opening; return () => mine !== opening; },
};
const programs = createPrograms(desk), games = createGames(desk);
const kinds = { [programs.name]: programs, [games.name]: games };

// --- What is played ------------------------------------------------------------------

function use(next, isBack = false) {
  const { program, kind } = next, isOther = session?.program.crc !== program.crc;
  letGo();
  sound.rest();
  leave();
  session = next;
  session.number ??= ++sessions;
  if (isOther) {
    moments = {};
    makeSlots();
    readSlots(program.crc);
  }
  $('name').textContent = program.name;
  tell('about', program.about ?? '');
  document.title = `${program.name}, Pocket emulators`;
  $('no-program').hidden = true;
  $('controls').hidden = false;
  for (const part of document.querySelectorAll('[data-for]')) part.hidden = part.dataset.for !== kind.name;
  document.body.dataset.kind = kind.name;
  [$('screen').width, $('screen').height] = kind.shape;
  if (isOther) inspector.reset();
  kind.show(session, isBack);
  showSlots();
  goHome(false);
  isStale = true;
  $('screen').focus();
}
/** Takes the place of what runs, and offers the way back. */
function replace(next, text) {
  const before = session;
  use(next);
  if (text) note.say(text, before && (() => use(before, true))); else note.clear();
}
/** Before something else is played, or the page is closed. */
function leave() {
  if (!session) return;
  session.kind.leave(session);
  const { crc } = session.program, look = session.kind.lookOf?.(session);
  if (!look || !recent.some((entry) => entry.crc === crc)) return;
  recent = recent.map((entry) => (entry.crc === crc ? { ...entry, ...look } : entry));
  store.put('recent', recent);
}
window.addEventListener('pagehide', leave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); });

// --- Files and cards -------------------------------------------------------------------

/** Says what was wrong with a file. Anything else is a mistake of this page. */
async function attempt(action) {
  try { await action(); } catch (error) {
    const isKnown = [FileError, CartridgeError, BatteryError, MomentError].some((known) => error instanceof known);
    note.say(isKnown ? error.message : 'This file could not be opened.');
    if (!isKnown) console.error(error);
  }
}
const showShelf = () => fillShelf($('shelf'), [...games.shelf, ...programs.shelf], { open: (card) => attempt(() => card.open()) });
function showRecent() {
  $('recent').hidden = !recent.length;
  fillShelf($('recent-cards'), recent.map((entry) => kinds[entry.kind].toCard(entry)), {
    open: ({ crc }) => attempt(() => {
      const entry = recent.find((one) => one.crc === crc);
      remember(entry);
      return kinds[entry.kind].openCard(entry);
    }),
    forget: ({ crc, name }) => attempt(async () => {
      const before = recent, file = await store.get(`rom/${crc}`);
      changeRecent(recent.filter((entry) => entry.crc !== crc));
      note.say(`${name} was taken from the list.`, () => {
        if (file) store.put(`rom/${crc}`, file);
        changeRecent(before);
      });
    }),
  });
}
function changeRecent(list) {
  for (const { crc } of recent) if (!list.some((entry) => entry.crc === crc)) store.remove(`rom/${crc}`);
  recent = list;
  showRecent();
  store.put('recent', recent);
}
function remember(entry) { changeRecent([entry, ...recent.filter(({ crc }) => crc !== entry.crc)].slice(0, RECENT)); }

function openFile(file, as = null) {
  return attempt(async () => {
    const bytes = await readBytes(file), name = withoutEnding(file.name);
    switch (as ?? kindOf(file.name, bytes)) {
      case 'moment': return openMoment(bytes);
      case 'source': return programs.edit({ name, source: new TextDecoder().decode(bytes) });
      case 'save': return games.openBattery(bytes);
      case 'game': return games.openFile(bytes, name);
      default: return programs.openFile(bytes, name, file.name);
    }
  });
}
let wanted = null; // what the file that is being picked is for, if a button for just that was pressed
function pick(as) {
  wanted = as;
  $('file').click();
}
$('open').addEventListener('click', () => pick(null));
$('save-in').addEventListener('click', () => pick('save'));
$('file').addEventListener('change', () => {
  const [file] = $('file').files;
  if (file) openFile(file, wanted);
  wanted = null;
  $('file').value = ''; // the same file may be opened again
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const [file] = e.dataTransfer.files;
  if (file) openFile(file);
});

let resume = false; // whether the program goes on when it is shown again
function goHome(home) {
  if (home && !$('home').hidden) return;
  $('home').hidden = !home;
  $('player').hidden = home;
  $('go-home').hidden = !session;
  $('go-home').textContent = home ? `Back to ${session.program.name}` : 'All programs';
}
$('go-home').addEventListener('click', () => {
  const home = $('home').hidden, { player } = session;
  if (home) { resume = player.playing; pause(); leave(); showRecent(); } else if (resume) player.play();
  goHome(home);
  if (!home) $('screen').focus();
});

// --- Playing -----------------------------------------------------------------------------

function pause() {
  if (session.player.playing) sound.rest();
  session.player.pause();
  isStale = true;
}
const toggle = () => { if (session.player.playing) pause(); else if (!session.kind.isOver(session)) session.player.play(); };
$('pause').addEventListener('click', toggle);
$('restart').addEventListener('click', () => session.kind.again(session));

const held = new Map(); // what is held on the keyboard and on the page: the button of the machine it stands for
function hold(id, button) {
  held.set(id, button);
  passOn();
}
function release(id) { if (held.delete(id)) passOn(); }
const passOn = () => session?.kind.hold(session.player, [...held.values()]);
function letGo() {
  held.clear();
  passOn();
  if (session) Object.assign(session.player, { rewinding: false, fast: false });
}
/** Makes a button of the page hold a button of the machine, or do something, as long as any pointer is on it. */
function whileHeld(element, button, begin = (id) => hold(id, button), end = release) {
  element.addEventListener('pointerdown', (e) => { element.setPointerCapture?.(e.pointerId); begin(`pointer ${e.pointerId}`); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) element.addEventListener(type, (e) => end(`pointer ${e.pointerId}`));
}
whileHeld($('rewind'), null, () => rewind(true), () => rewind(false));
whileHeld($('fast'), null, () => hurry(true), () => hurry(false));
function rewind(on) {
  if (on && !session.player.rewinding) sound.rest();
  session.player.rewinding = on;
}
function hurry(on) {
  if (on && !session.player.fast) sound.rest();
  session.player.fast = on;
}

// --- The debugger ------------------------------------------------------------------------

let looked = 0;
const inspector = createDebugger({ get: () => session, changed() { isStale = true; inspector.show(true); } });
/** Something that stops the program and moves it a little. */
const move = (action) => () => {
  pause();
  const result = session.player[action]();
  inspector.look();
  inspector.show(true);
  return result;
};
const MOVES = { step: move('step'), 'step-back': move('stepBack'), 'step-over': move('stepOver'), 'step-out': move('stepOut'), 'frame-on': move('frame'), 'frame-back': move('frameBack') };
MOVES['point-back'] = () => {
  const { player } = session, { frames } = player.history;
  if (!player.breakpoints.size) note.say('There is no breakpoint yet. Click a line of the program to make one.');
  else if (!move('backToBreakpoint')()) {
    note.say(player.looked < frames ? `No breakpoint was reached in the ${Math.round(player.looked / 60)} seconds before this moment.` : 'No breakpoint was reached before this moment.');
  }
};
for (const [id, action] of Object.entries(MOVES)) $(id).addEventListener('click', () => { if (!$('player').hidden) action(); });

// --- Saved moments ----------------------------------------------------------------------

const time = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
let slots = [];
/** The pictures in them have the shape of the machine's. */
function makeSlots() {
  const [width, height] = session.kind.shape;
  if (slots[0]?.canvas.width === width) return;
  slots = SLOTS.map((number) => {
    const canvas = make('canvas', { width, height });
    return { number, canvas, button: make('button', { type: 'button', 'aria-label': `Slot ${number}`, onclick: () => choose(number) }, canvas, make('span', {}, String(number))) };
  });
  $('slots').replaceChildren(...slots.map(({ button }) => button));
}
function choose(number) {
  slot = number;
  showSlots();
}
function showSlots() {
  for (const { number, canvas, button } of slots) {
    press(button, number === slot);
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    if (moments[number]) session.kind.drawPicture(canvas, moments[number], session);
  }
  $('slot-info').textContent = `Slot ${slot}: ${moments[slot] ? time.format(moments[slot].when) : 'empty'}`;
  $('load').disabled = !moments[slot];
}
const slotKey = (crc, number) => `moment/${crc}/${number}`;
async function readSlots(crc) {
  const mine = moments;
  for (const number of SLOTS) {
    const moment = await store.get(slotKey(crc, number));
    if (!(number in mine)) mine[number] = moment; // something may have been saved there meanwhile
  }
  if (mine === moments) showSlots();
}
function putMoment(crc, number, moment) {
  if (crc === session.program.crc) moments[number] = moment;
  if (moment) store.put(slotKey(crc, number), moment); else store.remove(slotKey(crc, number));
  showSlots();
}
function saveMoment() {
  const { program: { crc }, kind } = session, number = slot, old = moments[number];
  putMoment(crc, number, { bytes: kind.pack(session), ...kind.pictureOf(session), when: Date.now() });
  note.say(`Saved in slot ${number}.`, old && (() => putMoment(crc, number, old)));
}
function loadMoment() {
  if (moments[slot]) attempt(() => openMoment(moments[slot].bytes, `Slot ${slot} was loaded.`)); else note.say(`Slot ${slot} is empty.`);
}
/** Opens a moment, together with its program if that is known. */
function openMoment(bytes, text = 'The saved moment was loaded.') {
  desk.claim(); // a program that is still being looked up comes too late
  const what = about(bytes), kind = Object.values(kinds).find((one) => one.knows(what.machine));
  if (!kind) throw new MomentError('This file is not a saved moment of this page.');
  return kind.openMoment(bytes, what, text);
}
$('save').addEventListener('click', saveMoment);
$('load').addEventListener('click', loadMoment);
$('save-file').addEventListener('click', () => download(fileName(session.program.name, '.pemu'), session.kind.pack(session)));

// --- Colours and sound --------------------------------------------------------------------

function showLooks() {
  $('colours').value = looks.colours;
  $('smooth').checked = looks.smooth;
  $('volume').value = looks.volume;
  press($('mute'), looks.muted);
  [...$('swatch').children].forEach((part, at) => { part.style.background = COLOURS[looks.colours][at]; });
  sound.setVolume(looks.muted ? 0 : looks.volume / 100);
  isStale = true;
}
function changeLooks(change) {
  const recoloured = change.colours && change.colours !== looks.colours;
  looks = { ...looks, ...change };
  showLooks();
  if (recoloured) { showShelf(); showRecent(); if (session) showSlots(); }
  store.put('looks', looks);
}
$('colours').addEventListener('change', () => changeLooks({ colours: $('colours').value }));
$('smooth').addEventListener('change', () => changeLooks({ smooth: $('smooth').checked }));
$('volume').addEventListener('input', () => changeLooks({ volume: Number($('volume').value), muted: false }));
const mute = () => changeLooks({ muted: !looks.muted });
$('mute').addEventListener('click', mute);
for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => sound.wake(), { capture: true });

// --- The side -----------------------------------------------------------------------------

function showTab(name) {
  document.body.dataset.tab = name;
  for (const tab of ['program', 'debugger', 'editor', 'guide']) {
    $(tab).hidden = tab !== name;
    $(`tab-${tab}`).setAttribute('aria-selected', String(tab === name));
  }
  inspector.show(true);
}
for (const tab of $('tabs').children) tab.addEventListener('click', () => showTab(tab.id.slice('tab-'.length)));

// --- Keys -----------------------------------------------------------------------------------

const DO = { KeyP: toggle, KeyM: mute, KeyK: saveMoment, KeyL: loadMoment };
for (const number of SLOTS) DO[`Digit${number}`] = () => choose(number); // on the CHIP-8 these are keys of the machine
const AGAIN = { F10: MOVES.step, F9: MOVES['step-back'], F8: MOVES['step-over'], Period: MOVES['frame-on'], Comma: MOVES['frame-back'] }; // again and again while it is held
const HOLD = { Backspace: rewind, KeyG: hurry };
/** Whether the element that has the focus needs the key for itself. */
function isTaken({ target, code }) {
  if (/^F\d/.test(code)) return false;
  if (target.closest?.('textarea, select, input:not([type="range"], [type="checkbox"])')) return true;
  if (target.closest?.('input[type="range"]')) return /^(Arrow|Page|Home|End)/.test(code);
  return !!target.closest?.('button, summary, input') && /^(Space|Enter)$/.test(code);
}
window.addEventListener('keydown', (e) => {
  if (!session || $('player').hidden || e.ctrlKey || e.metaKey || e.altKey || isTaken(e)) return;
  const { kind } = session, button = kind.keyFor(e.code);
  if (button !== undefined) hold(e.code, button);
  else if (HOLD[e.code]) HOLD[e.code](true);
  else if (AGAIN[e.code]) AGAIN[e.code]();
  else if (DO[e.code]) { if (!e.repeat) DO[e.code](); }
  else return;
  e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  if (!session) return;
  release(e.code);
  HOLD[e.code]?.(false);
});
window.addEventListener('blur', letGo);
// After the mouse the keys go to the program again. `detail` is 0 for a click from the keyboard.
document.addEventListener('click', (e) => {
  if (session && !$('player').hidden && e.detail > 0 && e.target.closest('button, input[type="range"], input[type="checkbox"]') && !e.target.closest('#mistakes')) $('screen').focus();
});
document.addEventListener('change', (e) => { if (session && !$('player').hidden && e.target.closest('select')) $('screen').focus(); });

// --- Every picture of the display -------------------------------------------------------------

function resize() {
  const room = $('stage').getBoundingClientRect(), { width, height } = fitScreen(room.width, room.height, window.devicePixelRatio || 1, session.kind.shape);
  $('screen').style.width = `${width}px`;
  $('screen').style.height = `${height}px`;
}
let last = null;
function frame(now) {
  const passed = now - (last ?? now);
  last = now;
  note.look(now);
  if (session && !$('player').hidden) {
    const { player, kind } = session, wasPlaying = player.playing;
    resize();
    player.tick(passed);
    if (wasPlaying && !player.playing) { sound.rest(); isStale = true; }
    kind.draw(session, $('screen'), isStale);
    isStale = false;
    kind.look(session, now);
    if (!$('debugger').hidden && (!player.playing || now - looked >= LOOK)) { inspector.show(); looked = now; }
    const state = kind.stateOf(session);
    if ($('state').textContent !== state) $('state').textContent = state;
    $('state').className = kind.hasProblem(session) ? 'warning' : '';
    $('pause').textContent = player.playing ? 'Pause' : 'Continue';
    $('pause').disabled = kind.isOver(session);
  }
  requestAnimationFrame(frame);
}

async function begin() {
  showLooks();
  const [savedLooks, draft, list] = await Promise.all(['looks', 'draft', 'recent'].map((key) => store.get(key)));
  if (savedLooks && Object.hasOwn(COLOURS, savedLooks.colours)) { looks = { ...looks, ...savedLooks }; showLooks(); }
  if (typeof draft?.source === 'string') programs.setDraft(draft);
  recent = (list ?? []).map((entry) => ({ kind: programs.name, ...entry })) // the first version knew only CHIP-8
    .filter((entry) => Object.hasOwn(kinds, entry.kind)).map((entry) => kinds[entry.kind].cleanCard(entry));
  showShelf();
  showRecent();
  requestAnimationFrame(frame);
}
begin();
