// CHIP-8 on the page: its programs, its settings, its debugger and its editor.
import { Chip8, HEIGHT, WIDTH } from '../chip8/chip8.js';
import { assemble } from '../chip8/assembler.js';
import { guessMachine } from '../chip8/detect.js';
import { decompile } from '../chip8/disassembler.js';
import { MACHINES, QUIRKS, WAITS } from '../chip8/machines.js';
import { PROGRAMS } from '../chip8/programs/index.js';
import { crc32 } from '../shared/crc32.js';
import { MomentError, pack, unpack } from '../shared/moment.js';
import { createDebugger } from './debugger.js';
import { createEditor } from './editor.js';
import { download, fileName } from './files.js';
import { keyFor, KEYS } from './keys.js';
import { $, make, press } from './page.js';
import { COLOURS, drawDots, parts, Screen } from './picture.js';
import { Player } from './player.js';
import { cleanSettings, FASTEST, settingsFor, usual } from './settings.js';

const MACHINE = 'chip8'; // in saved moments
const SHAPE = [WIDTH, HEIGHT];
const LEVEL_MACHINES = ['chip8', 'superchip', 'xochip'];
const FLICKER = 0.5; // of the light that stays for a frame
const STILL = 200; // frames until the picture on a card
const LOOK = 100; // milliseconds between two looks into a machine that runs

const crcOf = (rom) => crc32(rom).toString(16).padStart(8, '0');
/** What the assembler knows about a program. */
const known = ({ names, registers, lines }, source) => ({ names, registers, lines, source });

/**
 * One of the two sides of the page, see `desk` in main.js. A session here is
 * { kind, program, settings, player } and what is known about the source of the
 * program: names, registers, lines and source.
 */
export function createPrograms(desk) {
  const { note, sound, store } = desk;
  const palette = () => COLOURS[desk.looks.colours].map(parts);
  /** The session, if it is one of these. */
  const mine = () => (desk.session?.kind === kind ? desk.session : null);

  // --- Programs ----------------------------------------------------------------------

  function start(program, settings, flags = []) {
    const player = new Player({ heard: (machine) => sound.hear(machine) });
    player.open(new Chip8(program.rom, { ...settings, seed: Math.floor(Math.random() * 2 ** 31) + 1, flags }));
    return { ...program.known, kind, program, settings, player };
  }
  /** For a new session of the same program. */
  function replaceKeeping(next, text) {
    const { session } = desk;
    next.player.breakpoints = session.player.breakpoints;
    for (const part of ['names', 'registers', 'lines', 'source']) next[part] = session[part];
    desk.replace(next, text);
  }
  /** `program` is { name, rom } and may have about, keys and known. */
  async function open(program, settings = null) {
    const isLate = desk.claim(), crc = crcOf(program.rom);
    const [chosen, flags] = await Promise.all([settings ? null : store.get(`settings/${crc}`), store.get(`flags/${crc}`)]);
    if (isLate()) return;
    const right = settings ?? cleanSettings(chosen) ?? program.settings ?? settingsFor(program.rom, program.name);
    desk.replace(start({ ...program, crc }, right, flags ?? []), desk.session && `${desk.session.program.name} was closed.`);
  }
  function openFile(rom, name, file) {
    const settings = settingsFor(rom, file);
    new Chip8(rom, settings); // refuses what does not fit
    desk.remember({ kind: kind.name, crc: crcOf(rom), name, rom, settings });
    return open({ name, rom, settings });
  }

  const shelf = PROGRAMS.map(({ source, ...program }) => {
    const built = assemble(source);
    return { ...program, rom: built.bytes, crc: crcOf(built.bytes), known: known(built, source), settings: { ...usual(built.machine), speed: built.speed ?? MACHINES[built.machine].speed } };
  });
  /** The picture on a card is the program itself after a few seconds. */
  const toCard = (entry) => ({
    ...entry,
    about: entry.about ?? MACHINES[entry.settings.machine].name,
    shape: SHAPE,
    preview(canvas) {
      const machine = new Chip8(entry.rom, entry.settings);
      for (let frame = 0; frame < STILL && !machine.stopped; frame++) machine.runFrame();
      drawDots(canvas, machine.display, palette());
      return () => { machine.runFrame(); drawDots(canvas, machine.display, palette()); };
    },
  });

  // --- The picture and the keys --------------------------------------------------------

  const screen = new Screen($('screen'));
  let drawn = -1, drawnFrame = 0; // the time of the picture on the page

  const pad = KEYS.map(({ key, label }) => {
    const use = make('span'), button = make('button', { type: 'button', tabIndex: -1 }, make('b', {}, key.toString(16).toUpperCase()), use, make('i', {}, label));
    desk.whileHeld(button, key);
    $('pad').append(button);
    return { key, button, use };
  });
  function labelPad({ keys }) {
    for (const { key, button, use } of pad) {
      use.textContent = keys?.[key] ?? '';
      button.setAttribute('aria-label', `Key ${key.toString(16).toUpperCase()} ${use.textContent}`.trim());
    }
  }
  function showPad({ machine: { asked }, keys }) {
    for (const { key, button, use } of pad) {
      const look = `${asked >> key & 1 || use.textContent ? 'used' : ''} ${keys >> key & 1 ? 'held' : ''}`;
      if (button.className !== look) button.className = look;
    }
  }

  // --- Machine and speed ----------------------------------------------------------------

  for (const [id, { name }] of Object.entries(MACHINES)) $('machine').append(make('option', { value: id }, name));
  for (const [quirk, text] of Object.entries(QUIRKS)) {
    const box = make('input', { type: 'checkbox', id: `quirk-${quirk}` });
    box.addEventListener('change', () => changeSettings({ quirks: { ...mine().settings.quirks, [quirk]: box.checked } }));
    $('quirks').append(make('label', { className: 'check' }, box, ` ${text}`));
  }
  const waits = make('select', { id: 'quirk-waits', 'aria-label': 'When sprites are drawn' }, ...Object.entries(WAITS).map(([value, text]) => make('option', { value }, text)));
  waits.addEventListener('change', () => changeSettings({ quirks: { ...mine().settings.quirks, waits: waits.value } }));
  $('quirks').append(waits);

  const speedAt = (place) => Math.round(FASTEST ** (place / 100));
  function showSettings() {
    const { settings: { machine, quirks }, player: { speed } } = mine();
    $('machine').value = machine;
    $('machine-about').textContent = MACHINES[machine].about;
    if (speedAt($('speed').value) !== speed) $('speed').value = 100 * Math.log(speed) / Math.log(FASTEST);
    $('speed-text').textContent = `${speed} instruction${speed === 1 ? '' : 's'} in each frame, ${(speed * 60).toLocaleString('en')} a second`;
    for (const quirk of Object.keys(QUIRKS)) $(`quirk-${quirk}`).checked = quirks[quirk];
    waits.value = quirks.waits;
  }
  /** Another machine is another run of the program. The speed can change in between. */
  function changeSettings(change) {
    const session = mine(), { program, settings, player } = session;
    const next = { ...settings, speed: player.speed, ...change };
    store.put(`settings/${program.crc}`, next);
    const isOther = next.machine !== settings.machine || JSON.stringify(next.quirks) !== JSON.stringify(settings.quirks);
    if (isOther) replaceKeeping(start(program, next, player.machine.flags), 'The program was started again with this setting.');
    else { session.settings = next; player.speed = next.speed; showSettings(); }
  }
  $('machine').addEventListener('change', () => changeSettings(usual($('machine').value)));
  $('speed').addEventListener('input', () => { mine().player.speed = speedAt($('speed').value); showSettings(); });
  $('speed').addEventListener('change', () => changeSettings({ speed: speedAt($('speed').value) }));
  $('usual').addEventListener('click', () => {
    const { program } = mine();
    changeSettings(program.settings ?? settingsFor(program.rom, program.name));
    store.remove(`settings/${program.crc}`);
  });

  // --- The debugger ------------------------------------------------------------------------

  let looked = 0;
  const inspector = createDebugger({ get: mine, changed: () => { desk.redraw(); inspector.show(true); } });
  /** Something that stops the program and moves it a little. */
  const move = (action) => () => {
    if (!mine() || $('player').hidden) return;
    const { player } = mine();
    if (player.playing) sound.rest();
    player[action]();
    desk.redraw();
    inspector.look();
    inspector.show(true);
  };
  const MOVES = { step: move('step'), 'step-back': move('stepBack'), 'step-over': move('stepOver'), 'step-out': move('stepOut'), 'frame-on': move('frame'), 'frame-back': move('frameBack') };
  MOVES['point-back'] = () => {
    if (!mine().player.breakpoints.size) { note.say('There is no breakpoint yet. Click a line of the program to make one.'); return; }
    move('backToBreakpoint')();
    if (!mine().player.isAtBreakpoint()) note.say('No breakpoint was reached before this moment.');
  };
  for (const [id, action] of Object.entries(MOVES)) $(id).addEventListener('click', action);

  // --- The editor ----------------------------------------------------------------------------

  const editor = createEditor({
    edited: () => store.put('draft', editor.get()),
    run({ name, source, built }) {
      const rom = built.bytes, machine = built.machine ?? (built.level ? LEVEL_MACHINES[built.level] : guessMachine(rom));
      const settings = { ...usual(machine), speed: built.speed ?? MACHINES[machine].speed };
      open({ name, rom, settings, known: known(built, source) }, built.machine ? settings : null);
    },
  });
  /** Puts a text into the editor, and offers the way back to the one before. */
  function edit(text) {
    const before = editor.get();
    desk.showTab('editor');
    if (before.source === text.source) return;
    editor.set(text);
    store.put('draft', text);
    if (before.source !== editor.empty.source) note.say('The text that was in the editor was replaced.', () => { editor.set(before); store.put('draft', before); });
  }
  $('new-text').addEventListener('click', () => edit(editor.empty));
  $('export-text').addEventListener('click', () => { const { name, source } = editor.get(); download(fileName(name, '.asm'), source); });
  $('export-program').addEventListener('click', () => { const { errors, bytes } = editor.build(); if (!errors.length) download(fileName(editor.get().name, '.ch8'), bytes); });
  $('to-editor').addEventListener('click', () => {
    const session = mine(), { program: { name, rom }, player: { machine: { level } } } = session;
    const source = session.source ?? decompile(rom, level);
    if (!session.source) Object.assign(session, known(assemble(source), source));
    edit({ name, source });
  });

  // --- What the page asks for ------------------------------------------------------------------

  const kind = {
    name: 'chip8',
    shape: SHAPE,
    shelf: shelf.map(toCard),
    keyFor,
    keys: { F10: MOVES.step, F9: MOVES['step-back'], F8: MOVES['step-over'], Period: MOVES['frame-on'], Comma: MOVES['frame-back'] },
    open, openFile, edit, toCard,
    openCard: (entry) => open({ name: entry.name, rom: entry.rom }),
    cleanCard: (entry) => ({ ...entry, settings: cleanSettings(entry.settings) ?? settingsFor(entry.rom, entry.name) }),
    setDraft: (text) => editor.set(text),

    show({ program }, isOther) {
      if (isOther) inspector.reset();
      showSettings();
      labelPad(program);
    },
    again: ({ program, settings, player }) => replaceKeeping(start(program, { ...settings, speed: player.speed }, player.machine.flags), 'The program was started again.'),
    hold(player, keys) { player.keys = keys.reduce((all, key) => all | 1 << key, 0); },
    leave() {},

    /** `isStale` if more than the time may have changed. Then nothing of the older picture stays. */
    draw({ player }, canvas, isStale) {
      const { machine } = player;
      if (machine.time === drawn && !isStale) return;
      const flows = !isStale && player.playing && !player.rewinding && desk.looks.smooth;
      screen.show(machine.display, palette(), flows ? FLICKER ** (machine.frame - drawnFrame) : 0);
      drawn = machine.time;
      drawnFrame = machine.frame;
    },
    look(session, now) {
      const { player, program } = session, { machine } = player;
      showPad(player);
      if (machine.flagsChanged) { machine.flagsChanged = false; store.put(`flags/${program.crc}`, [...machine.flags]); }
      if (!$('debugger').hidden && (!player.playing || now - looked >= LOOK)) { inspector.show(); looked = now; }
      if (!$('editor').hidden) editor.mark(!player.playing && session.source === $('source').value ? session.lines?.get(machine.pc) : undefined);
    },
    lookInside: () => inspector.show(true),
    stateOf({ player }) {
      const { machine } = player;
      if (player.rewinding) return player.history.frames > 0 ? 'Going back' : 'This is as far back as it goes';
      if (machine.problem) return machine.problem;
      if (machine.ended) return 'The program has ended.';
      if (!player.playing) return player.isAtBreakpoint() ? 'Stopped at a breakpoint' : 'Paused';
      if (player.fast) return 'Eight times as fast';
      return machine.waiting ? 'The program waits for a key' : '';
    },
    hasProblem: ({ player }) => !!player.machine.problem,
    isOver: ({ player }) => player.machine.stopped,

    // Saved moments
    pictureOf: ({ player }) => ({ dots: player.machine.display.slice() }),
    drawPicture: (canvas, { dots }) => drawDots(canvas, dots, palette()),
    pack: ({ program, settings, player }) => pack(MACHINE, program.crc, player.machine.save(), { ...settings, speed: player.speed, name: program.name }),
    knows: (machine) => machine === MACHINE,
    openMoment(bytes, { machine, program: crc, note: given }, text) {
      const { session } = desk, settings = cleanSettings(given);
      if (!settings) throw new MomentError('This file is not a saved moment of this page.');
      const program = [session?.program, ...shelf, ...desk.recent].find((one) => one?.crc === crc);
      if (!program) throw new MomentError(`This moment belongs to ${given.name ?? 'another program'}. Open that program first, and then this file.`);
      const next = start(program, settings);
      next.player.load(unpack(bytes, machine, crc, next.player.machine.save()));
      if (program === session?.program) replaceKeeping(next, text); else desk.replace(next, text);
    },
  };
  $('colours').append(...Object.keys(COLOURS).map((name) => make('option', { value: name }, name)));
  return kind;
}
