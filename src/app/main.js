import { Chip8 } from '../chip8/chip8.js';
import { assemble } from '../chip8/assembler.js';
import { guessMachine } from '../chip8/detect.js';
import { decompile } from '../chip8/disassembler.js';
import { MACHINES, QUIRKS, WAITS } from '../chip8/machines.js';
import { PROGRAMS } from '../chip8/programs/index.js';
import { crc32 } from '../shared/crc32.js';
import { about, MomentError, pack, unpack } from '../shared/moment.js';
import { createDebugger } from './debugger.js';
import { createEditor } from './editor.js';
import { download, FileError, fileName, kindOf, readBytes, withoutEnding } from './files.js';
import { keyFor, KEYS } from './keys.js';
import { createNote } from './note.js';
import { $, make, press, tell } from './page.js';
import { COLOURS, drawDots, fitScreen, parts, Screen } from './picture.js';
import { Player } from './player.js';
import { cleanSettings, FASTEST, settingsFor, usual } from './settings.js';
import { fillShelf } from './shelf.js';
import { Sound } from './sound.js';
import { createStore } from './store.js';

const CHIP8 = 'chip8'; // in saved moments
const LEVEL_MACHINES = ['chip8', 'superchip', 'xochip'];
const SLOTS = [1, 2, 3, 4];
const RECENT = 12; // programs from files that are remembered
const FLICKER = 0.5; // of the light that stays for a frame

const store = createStore(() => window.indexedDB);
const note = createNote();
const sound = new Sound(() => new (window.AudioContext ?? window.webkitAudioContext)());
const screen = new Screen($('screen'));

/**
 * What is played: { number, program, settings, player } and what is known about
 * the source: names, registers, lines and source. Opening, restarting and loading
 * make a new session, so the old one can be brought back.
 */
let session = null, sessions = 0, opening = 0;
let slot = 1, moments = {}; // the saved moments of this program, by slot
let looks = { colours: 'Night', smooth: true, volume: 50, muted: false };
const palette = () => COLOURS[looks.colours].map(parts);

async function kept(action) {
  const result = await action;
  $('storage-note').hidden = store.lasting;
  return result;
}
const crcOf = (rom) => crc32(rom).toString(16).padStart(8, '0');

// --- Programs ----------------------------------------------------------------------

/** What the assembler knows about a program. */
const known = ({ names, registers, lines }, source) => ({ names, registers, lines, source });

function start(program, settings, flags = []) {
  const player = new Player({ heard: (machine) => sound.hear(machine) });
  player.open(new Chip8(program.rom, { ...settings, seed: Math.floor(Math.random() * 2 ** 31) + 1, flags }));
  return { ...program.known, number: ++sessions, program, settings, player };
}

function use(next) {
  const other = session?.program.crc !== next.program.crc;
  letGo();
  sound.rest();
  session = next;
  if (other) {
    moments = {};
    readSlots(next.program.crc);
    inspector.reset();
  }
  const { program } = session;
  $('name').textContent = program.name;
  tell('about', program.about ?? '');
  document.title = `${program.name}, Pocket emulators`;
  $('no-program').hidden = true;
  $('controls').hidden = false;
  showSettings();
  labelPad();
  goHome(false);
  drawn = -1;
  $('screen').focus();
}
/** Takes the place of the program that runs, and offers the way back. */
function replace(next, text) {
  const before = session;
  use(next);
  if (text) note.say(text, before && (() => use(before))); else note.clear();
}

/** `program` is { name, rom } and may have about, keys and known. */
async function openProgram(program, settings = null) {
  const mine = ++opening, crc = crcOf(program.rom);
  const [chosen, flags] = await Promise.all([settings ? null : kept(store.get(`settings/${crc}`)), kept(store.get(`flags/${crc}`))]);
  if (mine !== opening) return;
  const right = settings ?? cleanSettings(chosen) ?? program.settings ?? settingsFor(program.rom, program.name);
  replace(start({ ...program, crc }, right, flags ?? []), session && `${session.program.name} was closed.`);
}

const shelf = PROGRAMS.map(({ source, ...program }) => {
  const built = assemble(source);
  return { ...program, rom: built.bytes, crc: crcOf(built.bytes), known: known(built, source), settings: { ...usual(built.machine), speed: built.speed ?? MACHINES[built.machine].speed } };
});
const showShelf = () => fillShelf($('shelf'), shelf, { colours: palette, open: (card) => openProgram(card) });

let recent = []; // { crc, name, rom, settings }
function showRecent() {
  $('recent').hidden = !recent.length;
  fillShelf($('recent-cards'), recent.map((card) => ({ ...card, about: MACHINES[card.settings.machine].name })), {
    colours: palette,
    open: (card) => { remember(card); openProgram({ name: card.name, rom: card.rom }); },
    forget: ({ crc, name }) => {
      const before = recent;
      changeRecent(recent.filter((card) => card.crc !== crc));
      note.say(`${name} was taken from the list.`, () => changeRecent(before));
    },
  });
}
function changeRecent(list) {
  recent = list;
  showRecent();
  kept(store.put('recent', recent));
}
const remember = ({ name, rom, settings = settingsFor(rom, name), crc = crcOf(rom) }) => changeRecent([{ name, rom, settings, crc }, ...recent.filter((card) => card.crc !== crc)].slice(0, RECENT));

async function openFile(file) {
  try {
    const bytes = await readBytes(file), kind = kindOf(file.name, bytes), name = withoutEnding(file.name);
    if (kind === 'moment') { openMoment(bytes); return; }
    if (kind === 'source') { edit({ name, source: new TextDecoder().decode(bytes) }); return; }
    const settings = settingsFor(bytes, file.name);
    new Chip8(bytes, settings); // refuses what does not fit
    remember({ name, rom: bytes, settings });
    await openProgram({ name, rom: bytes, settings });
  } catch (error) {
    note.say(error instanceof FileError || error instanceof MomentError ? error.message : 'This file could not be opened.');
  }
}
$('open').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => {
  const [file] = $('file').files;
  if (file) openFile(file);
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
  if (home) { resume = player.playing; pause(); } else if (resume) player.play();
  goHome(home);
  if (!home) $('screen').focus();
});

// --- Playing -----------------------------------------------------------------------

function pause() {
  if (session.player.playing) sound.rest();
  session.player.pause();
  drawn = -1; // to show the picture without what fades away
}
const toggle = () => { if (session.player.playing) pause(); else session.player.play(); };
$('pause').addEventListener('click', toggle);
$('restart').addEventListener('click', restart);
function restart() {
  const { program, settings, player } = session;
  replaceKeeping(start(program, { ...settings, speed: player.speed }, player.machine.flags), 'The program was started again.');
}
/** For a new session of the same program. */
function replaceKeeping(next, text) {
  next.player.breakpoints = session.player.breakpoints;
  for (const part of ['names', 'registers', 'lines', 'source']) next[part] = session[part];
  replace(next, text);
}

const held = new Map(); // what is held on the keyboard and on the pad: the key it stands for
function press16(id, key) {
  if (key === null) held.delete(id); else held.set(id, key);
  if (session) session.player.keys = [...held.values()].reduce((all, one) => all | 1 << one, 0);
}
function letGo() {
  held.clear();
  if (session) Object.assign(session.player, { keys: 0, rewinding: false, fast: false });
}
/** A button that does something as long as it is held, by any pointer. */
function whileHeld(button, begin, end) {
  button.addEventListener('pointerdown', (e) => { button.setPointerCapture?.(e.pointerId); begin(`pointer ${e.pointerId}`); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, (e) => end(`pointer ${e.pointerId}`));
}
whileHeld($('rewind'), () => rewind(true), () => rewind(false));
whileHeld($('fast'), () => { session.player.fast = true; }, () => { session.player.fast = false; });
function rewind(on) {
  if (on && !session.player.rewinding) sound.rest();
  session.player.rewinding = on;
}

const pad = KEYS.map(({ key, label }) => {
  const use16 = make('span'), button = make('button', { type: 'button', tabIndex: -1 }, make('b', {}, key.toString(16).toUpperCase()), use16, make('i', {}, label));
  whileHeld(button, (id) => press16(id, key), (id) => press16(id, null));
  $('pad').append(button);
  return { key, button, use16 };
});
function labelPad() {
  for (const { key, button, use16 } of pad) {
    use16.textContent = session.program.keys?.[key] ?? '';
    button.setAttribute('aria-label', `Key ${key.toString(16).toUpperCase()} ${use16.textContent}`.trim());
  }
}
function showPad({ asked }, keys) {
  for (const { key, button, use16 } of pad) {
    const look = `${asked >> key & 1 || use16.textContent ? 'used' : ''} ${keys >> key & 1 ? 'held' : ''}`;
    if (button.className !== look) button.className = look;
  }
}

function stateOf({ player }) {
  const { machine } = player;
  if (player.rewinding) return player.history.frames > 0 ? 'Going back' : 'This is as far back as it goes';
  if (machine.problem) return machine.problem;
  if (machine.ended) return 'The program has ended.';
  if (!player.playing) return player.isAtBreakpoint() ? 'Stopped at a breakpoint' : 'Paused';
  if (player.fast) return 'Eight times as fast';
  return machine.waiting ? 'The program waits for a key' : '';
}

// --- Machine and speed ----------------------------------------------------------------

for (const [id, { name }] of Object.entries(MACHINES)) $('machine').append(make('option', { value: id }, name));
for (const [quirk, text] of Object.entries(QUIRKS)) {
  const box = make('input', { type: 'checkbox', id: `quirk-${quirk}` });
  box.addEventListener('change', () => changeSettings({ quirks: { ...session.settings.quirks, [quirk]: box.checked } }));
  $('quirks').append(make('label', { className: 'check' }, box, ` ${text}`));
}
const waits = make('select', { id: 'quirk-waits', 'aria-label': 'When sprites are drawn' }, ...Object.entries(WAITS).map(([value, text]) => make('option', { value }, text)));
waits.addEventListener('change', () => changeSettings({ quirks: { ...session.settings.quirks, waits: waits.value } }));
$('quirks').append(waits);

const speedAt = (place) => Math.round(FASTEST ** (place / 100));
function showSettings() {
  const { settings: { machine, quirks }, player: { speed } } = session;
  $('machine').value = machine;
  $('machine-about').textContent = MACHINES[machine].about;
  if (speedAt($('speed').value) !== speed) $('speed').value = 100 * Math.log(speed) / Math.log(FASTEST);
  $('speed-text').textContent = `${speed} instruction${speed === 1 ? '' : 's'} in each frame, ${(speed * 60).toLocaleString('en')} a second`;
  for (const quirk of Object.keys(QUIRKS)) $(`quirk-${quirk}`).checked = quirks[quirk];
  waits.value = quirks.waits;
}
/** Another machine is another run of the program. The speed can change in between. */
function changeSettings(change) {
  const { program, settings, player } = session;
  const next = { ...settings, speed: player.speed, ...change };
  kept(store.put(`settings/${program.crc}`, next));
  const isOther = next.machine !== settings.machine || JSON.stringify(next.quirks) !== JSON.stringify(settings.quirks);
  if (isOther) replaceKeeping(start(program, next, player.machine.flags), 'The program was started again with this setting.');
  else { session.settings = next; player.speed = next.speed; showSettings(); }
}
$('machine').addEventListener('change', () => changeSettings(usual($('machine').value)));
$('speed').addEventListener('input', () => { session.player.speed = speedAt($('speed').value); showSettings(); });
$('speed').addEventListener('change', () => changeSettings({ speed: speedAt($('speed').value) }));
$('usual').addEventListener('click', () => {
  const { program } = session;
  changeSettings(program.settings ?? settingsFor(program.rom, program.name));
  kept(store.remove(`settings/${program.crc}`));
});

// --- Saved moments ----------------------------------------------------------------------

const time = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const slots = SLOTS.map((number) => {
  const canvas = make('canvas', { width: 128, height: 64 }), button = make('button', { type: 'button', 'aria-label': `Slot ${number}`, onclick: () => { slot = number; showSlots(); } }, canvas, make('span', {}, String(number)));
  $('slots').append(button);
  return { number, canvas, button };
});
function showSlots() {
  for (const { number, canvas, button } of slots) {
    press(button, number === slot);
    canvas.getContext('2d').clearRect(0, 0, 128, 64);
    if (moments[number]) drawDots(canvas, moments[number].dots, palette());
  }
  $('slot-info').textContent = `Slot ${slot}: ${moments[slot] ? time.format(moments[slot].when) : 'empty'}`;
  $('load').disabled = !moments[slot];
}
const slotKey = (crc, number) => `moment/${crc}/${number}`;
async function readSlots(crc) {
  const mine = moments;
  showSlots();
  for (const number of SLOTS) {
    const moment = await kept(store.get(slotKey(crc, number)));
    if (!(number in mine)) mine[number] = moment; // something may have been saved there meanwhile
  }
  if (mine === moments) showSlots();
}
function putMoment(crc, number, moment) {
  if (crc === session.program.crc) moments[number] = moment;
  kept(moment ? store.put(slotKey(crc, number), moment) : store.remove(slotKey(crc, number)));
  showSlots();
}
function packed() {
  const { program, settings, player } = session;
  return pack(CHIP8, program.crc, player.machine.save(), { ...settings, speed: player.speed, name: program.name });
}
function saveMoment() {
  const { program: { crc }, player } = session, number = slot, old = moments[number];
  putMoment(crc, number, { bytes: packed(), dots: player.machine.display.slice(), when: Date.now() });
  note.say(`Saved in slot ${number}.`, old && (() => putMoment(crc, number, old)));
}
function loadMoment() {
  if (!moments[slot]) { note.say(`Slot ${slot} is empty.`); return; }
  openMoment(moments[slot].bytes, `Slot ${slot} was loaded.`);
}
/** Opens a moment, together with its program if that is known. */
function openMoment(bytes, text = 'The saved moment was loaded.') {
  opening++; // a program that is still being looked up comes too late
  try {
    const { machine, program: crc, note: given } = about(bytes), settings = cleanSettings(given);
    if (machine !== CHIP8 || !settings) throw new MomentError('This file is not a saved moment of this page.');
    const program = [session?.program, ...shelf, ...recent].find((one) => one?.crc === crc);
    if (!program) throw new MomentError(`This moment belongs to ${given.name ?? 'another program'}. Open that program first, and then this file.`);
    const next = start(program, settings);
    next.player.load(unpack(bytes, machine, crc, next.player.machine.save()));
    if (program === session?.program) replaceKeeping(next, text); else replace(next, text);
  } catch (error) {
    if (!(error instanceof MomentError)) throw error;
    note.say(error.message);
  }
}
$('save').addEventListener('click', saveMoment);
$('load').addEventListener('click', loadMoment);
$('save-file').addEventListener('click', () => download(fileName(session.program.name, '.pemu'), packed()));

// --- Colours and sound --------------------------------------------------------------------

for (const name of Object.keys(COLOURS)) $('colours').append(make('option', { value: name }, name));
function showLooks() {
  $('colours').value = looks.colours;
  $('smooth').checked = looks.smooth;
  $('volume').value = looks.volume;
  press($('mute'), looks.muted);
  [...$('swatch').children].forEach((part, at) => { part.style.background = COLOURS[looks.colours][at]; });
  sound.setVolume(looks.muted ? 0 : looks.volume / 100);
  drawn = -1;
}
function changeLooks(change) {
  const recoloured = change.colours && change.colours !== looks.colours;
  looks = { ...looks, ...change };
  showLooks();
  if (recoloured) { showShelf(); showRecent(); if (session) showSlots(); }
  kept(store.put('looks', looks));
}
$('colours').addEventListener('change', () => changeLooks({ colours: $('colours').value }));
$('smooth').addEventListener('change', () => changeLooks({ smooth: $('smooth').checked }));
$('volume').addEventListener('input', () => changeLooks({ volume: Number($('volume').value), muted: false }));
const mute = () => changeLooks({ muted: !looks.muted });
$('mute').addEventListener('click', mute);
for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => sound.wake(), { capture: true });

// --- The side -----------------------------------------------------------------------------

const TABS = ['program', 'debugger', 'editor', 'guide'];
function showTab(name) {
  document.body.dataset.tab = name;
  for (const tab of TABS) {
    $(tab).hidden = tab !== name;
    $(`tab-${tab}`).setAttribute('aria-selected', String(tab === name));
  }
  inspector.show(true);
}
for (const tab of TABS) $(`tab-${tab}`).addEventListener('click', () => showTab(tab));

const inspector = createDebugger({ get: () => session, changed: () => { drawn = -1; inspector.show(true); } });
/** Something that stops the program and moves it a little. */
const move = (action) => () => {
  if (!session || $('player').hidden) return;
  if (session.player.playing) sound.rest();
  session.player[action]();
  drawn = -1;
  inspector.look();
  inspector.show(true);
};
const MOVES = { step: move('step'), 'step-back': move('stepBack'), 'step-over': move('stepOver'), 'step-out': move('stepOut'), 'frame-on': move('frame'), 'frame-back': move('frameBack') };
MOVES['point-back'] = () => {
  if (!session.player.breakpoints.size) { note.say('There is no breakpoint yet. Click a line of the program to make one.'); return; }
  move('backToBreakpoint')();
  if (!session.player.isAtBreakpoint()) note.say('No breakpoint was reached before this moment.');
};
for (const [id, action] of Object.entries(MOVES)) $(id).addEventListener('click', action);

const editor = createEditor({
  edited: () => kept(store.put('draft', editor.get())),
  run({ name, source, built }) {
    const rom = built.bytes, machine = built.machine ?? (built.level ? LEVEL_MACHINES[built.level] : guessMachine(rom));
    const settings = { ...usual(machine), speed: built.speed ?? MACHINES[machine].speed };
    openProgram({ name, rom, settings, known: known(built, source) }, built.machine ? settings : null);
  },
});
/** Puts a text into the editor, and offers the way back to the one before. */
function edit(text) {
  const before = editor.get();
  showTab('editor');
  if (before.source === text.source) return;
  editor.set(text);
  kept(store.put('draft', text));
  if (before.source !== editor.empty.source) note.say('The text that was in the editor was replaced.', () => { editor.set(before); kept(store.put('draft', before)); });
}
$('new-text').addEventListener('click', () => edit(editor.empty));
$('export-text').addEventListener('click', () => { const { name, source } = editor.get(); download(fileName(name, '.asm'), source); });
$('export-program').addEventListener('click', () => { const { errors, bytes } = editor.build(); if (!errors.length) download(fileName(editor.get().name, '.ch8'), bytes); });
$('to-editor').addEventListener('click', () => {
  const { program: { name, rom }, player: { machine: { level } } } = session;
  const source = session.source ?? decompile(rom, level);
  if (!session.source) Object.assign(session, known(assemble(source), source));
  edit({ name, source });
});

// --- Keys -----------------------------------------------------------------------------------

const DO = {
  KeyP: toggle, KeyM: mute, KeyK: saveMoment, KeyL: loadMoment,
  F10: MOVES.step, F9: MOVES['step-back'], F8: MOVES['step-over'], Period: MOVES['frame-on'], Comma: MOVES['frame-back'],
};
const REPEATS = new Set(['F10', 'F9', 'F8', 'Period', 'Comma']);
const HOLD = { Backspace: (on) => rewind(on), KeyG: (on) => { session.player.fast = on; } };
/** Whether the element that has the focus needs the key for itself. */
function isTaken({ target, code }) {
  if (/^F\d/.test(code)) return false;
  if (target.closest?.('textarea, select, input:not([type="range"], [type="checkbox"])')) return true;
  if (target.closest?.('input[type="range"]')) return /^(Arrow|Page|Home|End)/.test(code);
  return !!target.closest?.('button, summary, input') && /^(Space|Enter)$/.test(code);
}
window.addEventListener('keydown', (e) => {
  if (!session || $('player').hidden || e.ctrlKey || e.metaKey || e.altKey || isTaken(e)) return;
  const key = keyFor(e.code);
  if (key !== undefined) press16(e.code, key);
  else if (HOLD[e.code]) HOLD[e.code](true);
  else if (DO[e.code]) { if (!e.repeat || REPEATS.has(e.code)) DO[e.code](); }
  else return;
  e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  if (!session) return;
  press16(e.code, null);
  HOLD[e.code]?.(false);
});
window.addEventListener('blur', letGo);
// After the mouse the keys go to the program again. `detail` is 0 for a click from the keyboard.
document.addEventListener('click', (e) => {
  if (session && !$('player').hidden && e.detail > 0 && e.target.closest('button, input[type="range"], input[type="checkbox"]') && !e.target.closest('#mistakes')) $('screen').focus();
});
for (const id of ['machine', 'colours', 'quirk-waits']) $(id).addEventListener('change', () => { if (session && !$('player').hidden) $('screen').focus(); });

// --- Every picture of the display -------------------------------------------------------------

const LOOK = 100; // milliseconds between two looks into a machine that runs
let looked = 0;
let last = null, drawn = -1, drawnFrame = 0; // the time of the picture on the page, or -1 if something else has changed
function draw() {
  const { player } = session, { machine } = player;
  if (machine.time === drawn) return;
  const flows = drawn >= 0 && player.playing && !player.rewinding && looks.smooth;
  screen.show(machine.display, palette(), flows ? FLICKER ** (machine.frame - drawnFrame) : 0);
  drawn = machine.time;
  drawnFrame = machine.frame;
}
function resize() {
  const room = $('stage').getBoundingClientRect(), { width, height } = fitScreen(room.width, room.height, window.devicePixelRatio || 1);
  $('screen').style.width = `${width}px`;
  $('screen').style.height = `${height}px`;
}
function frame(now) {
  const passed = now - (last ?? now);
  last = now;
  note.look(now);
  if (session && !$('player').hidden) {
    const { player, program } = session, { machine } = player, wasPlaying = player.playing;
    resize();
    player.tick(passed);
    if (wasPlaying && !player.playing) { sound.rest(); drawn = -1; }
    draw();
    showPad(machine, player.keys);
    const state = stateOf(session);
    if ($('state').textContent !== state) $('state').textContent = state;
    $('state').className = machine.problem ? 'warning' : '';
    $('pause').textContent = player.playing ? 'Pause' : 'Continue';
    $('pause').disabled = machine.stopped;
    if (machine.flagsChanged) { machine.flagsChanged = false; kept(store.put(`flags/${program.crc}`, [...machine.flags])); }
    if (!$('debugger').hidden && (!player.playing || now - looked >= LOOK)) { inspector.show(); looked = now; }
    if (!$('editor').hidden) editor.mark(!player.playing && session.source === $('source').value ? session.lines?.get(machine.pc) : undefined);
  }
  requestAnimationFrame(frame);
}

async function begin() {
  showLooks();
  const [savedLooks, draft, list] = await Promise.all(['looks', 'draft', 'recent'].map((key) => kept(store.get(key))));
  if (savedLooks && savedLooks.colours in COLOURS) { looks = { ...looks, ...savedLooks }; showLooks(); }
  if (typeof draft?.source === 'string') editor.set(draft);
  recent = (list ?? []).map((card) => ({ ...card, settings: cleanSettings(card.settings) ?? settingsFor(card.rom, card.name) }));
  showShelf();
  showRecent();
  requestAnimationFrame(frame);
}
begin();
