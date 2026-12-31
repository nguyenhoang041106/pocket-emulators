// The Game Boy on the page: its games, what their cartridges keep, and its colours.
import { assemble } from '../gameboy/assembler.js';
import { loadBattery, saveBattery } from '../gameboy/cartridge/battery.js';
import { loadCartridge } from '../gameboy/cartridge/load.js';
import { GameBoy } from '../gameboy/gameboy.js';
import { CARTRIDGES } from '../gameboy/programs/index.js';
import { crc32 } from '../shared/crc32.js';
import { MomentError, pack, unpack } from '../shared/moment.js';
import { buttonFor, BUTTONS, pressed } from './buttons.js';
import { download, FileError, fileName } from './files.js';
import { GamePlayer } from './gameplayer.js';
import { insideGameBoy } from './inside-gameboy.js';
import { createKeeper } from './keeper.js';
import { cleanGameSettings, coloursFor, drawGame, HEIGHT, MODELS, SHADES, TONES, WIDTH } from './lcd.js';
import { $, make, tell } from './page.js';

const MACHINES = { first: 'Game Boy', color: 'Game Boy Color' }; // in saved moments, too
const SHAPE = [WIDTH, HEIGHT];
const DOTS = 154 * 456, STILL = 8 * DOTS; // one frame, and the time until the picture on the card of a cartridge

const seconds = () => Date.now() / 1000;
const size = (bytes) => (bytes < 1024 * 1024 ? `${bytes / 1024} KB` : `${bytes / 1024 / 1024} MB`);
const madeFor = ({ color, colorOnly }) => (colorOnly ? 'Made only for the Game Boy Color' : color ? 'Made for the Game Boy Color and the first one' : 'Made for the first Game Boy');
const numberOf = (id) => id.toString(16).padStart(8, '0');
const same = (a, b) => a.length === b.length && a.every((value, at) => value === b[at]);

/**
 * One of the two sides of the page, see `desk` in main.js. A session here is
 * { kind, program, settings, player, cartridge, keeper }, and the names of the
 * places in the game if the page knows them.
 */
export function createGames(desk) {
  const { note, sound, store } = desk;
  const mine = () => (desk.session?.kind === kind ? desk.session : null);

  /** Switches a machine on. `battery` is what the cartridge has kept. */
  function start(program, settings, battery = null) {
    const cartridge = loadCartridge(program.rom);
    if (battery) loadBattery(cartridge, battery, seconds());
    const player = new GamePlayer(new GameBoy(cartridge, { color: settings.model === 'color' }), {
      heard({ bus }, fast) {
        const samples = bus.sound.take();
        if (!fast) sound.stream(samples);
      },
    });
    const keeper = createKeeper(cartridge, () => {
      const bytes = saveBattery(cartridge, seconds());
      if (bytes) store.put(`battery/${program.crc}`, { bytes, when: Date.now() });
    });
    return { kind, program, settings, player, cartridge, keeper, names: program.names };
  }
  /** The same game from its start, with what its cartridge has now or with something else. */
  function again({ program, settings, cartridge, player }, battery = saveBattery(cartridge, seconds())) {
    const next = start(program, settings, battery);
    next.player.breakpoints = player.breakpoints;
    return next;
  }

  /** `own` is what the page knows of its own cartridges, which it never has to remember. */
  async function open(rom, name, own = null) {
    const { id, header, warnings } = loadCartridge(rom); // refuses what is no game
    const crc = numberOf(id), about = own?.about ?? `${madeFor(header)}, ${size(rom.length)}.`;
    const isLate = desk.claim();
    const [chosen, battery] = await Promise.all([store.get(`settings/${crc}`), store.get(`battery/${crc}`)]);
    if (isLate()) return;
    const { session } = desk, runs = session?.kind === kind && session.program.crc === crc;
    const program = { crc, name, rom, header, warnings, about, names: own?.names };
    const next = start(program, cleanGameSettings(chosen, header), runs ? saveBattery(session.cartridge, seconds()) : battery?.bytes);
    if (!shelf.some((one) => one.crc === crc)) {
      store.put(`rom/${crc}`, rom);
      desk.remember({ kind: kind.name, crc, name, about: MACHINES[next.settings.model], ...lookOf(next) });
    }
    desk.replace(next, session && `${session.program.name} was closed.`);
  }

  const shelf = CARTRIDGES.map(({ source, ...card }) => {
    const { rom, names } = assemble(source), about = card.about;
    return {
      ...card, rom, names, crc: numberOf(crc32(rom)), shape: SHAPE,
      preview(canvas) {
        const machine = new GameBoy(loadCartridge(rom)), { ppu, sound: ears } = machine.bus;
        const goOn = (dots) => {
          for (let left = dots / 4; left > 0;) left -= machine.step();
          ears.take();
          drawGame(canvas, ppu.screen, tableOf({ model: 'color', tone: 'Bright' }));
        };
        goOn(STILL);
        return () => goOn(DOTS);
      },
      open: () => open(rom, card.name, { names, about }),
    };
  });

  // --- The picture and the buttons -------------------------------------------------------------

  const tableOf = ({ model, shades, tone }) => coloursFor({ isColor: model === 'color', shades, tone });
  const pictureOf = ({ player, settings }) => ({ dots: player.machine.bus.ppu.screen.slice(), model: settings.model });
  /** What a card in the list needs for its picture. */
  const lookOf = (session) => ({ ...pictureOf(session), settings: session.settings });

  const pad = BUTTONS.map(({ button, label }) => {
    const name = button.length > 1 ? button[0].toUpperCase() + button.slice(1) : button.toUpperCase(), isWay = label.length === 1 && button.length > 1;
    const element = make('button', { type: 'button', tabIndex: -1, className: button, 'aria-label': name }, make('b', {}, isWay ? label : name), ...(isWay ? [] : [make('i', {}, label)]));
    desk.whileHeld(element, button);
    $('joypad').append(element);
    return { button, element };
  });
  let held = new Set();

  // --- The machine, its colours and its cartridge --------------------------------------------------

  $('model').append(...Object.entries(MODELS).map(([value, text]) => make('option', { value }, text)));
  $('shades').append(...Object.keys(SHADES).map((name) => make('option', { value: name }, name)));
  $('tone').append(...Object.entries(TONES).map(([value, text]) => make('option', { value }, text)));
  function showSettings() {
    const { settings: { model, shades, tone }, program: { header } } = mine();
    $('model').value = model;
    $('shades').value = shades;
    $('tone').value = tone;
    $('model-part').hidden = !header.color || header.colorOnly;
    $('shades-part').hidden = model === 'color';
    $('tone-part').hidden = model !== 'color';
    const table = coloursFor({ isColor: false, shades });
    [...$('shades-swatch').children].forEach((part, at) => { const word = table[at]; part.style.background = `rgb(${word & 255}, ${word >> 8 & 255}, ${word >> 16 & 255})`; });
  }
  function changeSettings(change) {
    const session = mine(), settings = { ...session.settings, ...change };
    store.put(`settings/${session.program.crc}`, settings);
    if (settings.model !== session.settings.model) desk.replace(again({ ...session, settings }), 'The game was started again on this machine.');
    else {
      session.settings = settings;
      showSettings();
      desk.redraw();
      desk.showSlots();
    }
  }
  for (const id of ['model', 'shades', 'tone']) $(id).addEventListener('change', () => changeSettings({ [id]: $(id).value }));

  $('save-out').addEventListener('click', () => download(fileName(mine().program.name, '.sav'), saveBattery(mine().cartridge, seconds())));
  function openBattery(bytes) {
    if (!mine()) throw new FileError('This is the save of a cartridge. Open the game first, and then this file.');
    const next = again(mine(), bytes);
    next.cartridge.unsaved = true; // so that the browser keeps it as well
    desk.replace(next, 'The save was put on the cartridge, and the game was started again.');
  }

  // --- What the page asks for ------------------------------------------------------------------------

  const kind = {
    name: 'game',
    shape: SHAPE,
    shelf,
    keyFor: buttonFor,
    inside: insideGameBoy,
    openFile: open, openBattery, pictureOf, lookOf,
    toCard: (entry) => ({ ...entry, shape: SHAPE, preview: (canvas) => { drawGame(canvas, entry.dots, tableOf({ ...entry.settings, model: entry.model })); return null; } }),
    async openCard({ name, crc }) {
      const rom = await store.get(`rom/${crc}`);
      if (!rom) throw new FileError('The browser has not kept this game. Open its file again.');
      return open(rom, name);
    },
    cleanCard: (entry) => entry,

    show(session, isBack) {
      const { program: { header, warnings }, cartridge } = session;
      if (isBack) cartridge.unsaved = true; // a newer run may have kept something else
      tell('warnings', warnings.join(' '));
      const keeps = saveBattery(cartridge, 0) !== null;
      $('battery-tools').hidden = !keeps;
      $('battery-about').textContent = keeps
        ? `The game keeps this by itself when you save in the game${header.clock ? ', together with its clock' : ''}. It is there again next time.`
        : 'This game keeps nothing on its cartridge. Use a saved moment.';
      showSettings();
    },
    again: (session) => desk.replace(again(session), 'The game was started again.'),
    hold(player, buttons) {
      held = pressed(buttons);
      player.hold(held);
    },
    leave: ({ keeper }) => keeper.now(),

    draw: ({ player, settings }, canvas) => drawGame(canvas, player.machine.bus.ppu.screen, tableOf(settings)),
    look({ keeper }, now) {
      keeper.look(now);
      for (const { button, element } of pad) if (element.classList.contains('held') !== held.has(button)) element.classList.toggle('held');
    },
    stateOf({ player }) {
      if (player.rewinding) return player.canGoBack ? 'Going back' : 'This is as far back as it goes';
      if (!player.playing && !player.problem) return player.isAtBreakpoint() ? 'Stopped at a breakpoint' : 'Paused';
      return player.problem || (player.fast ? 'Up to eight times as fast' : '');
    },
    hasProblem: ({ player }) => !!player.problem,
    isOver: ({ player }) => !!player.problem,

    // Saved moments
    drawPicture: (canvas, { dots, model }, { settings }) => drawGame(canvas, dots, tableOf({ ...settings, model })),
    pack: ({ program, settings, player }) => pack(MACHINES[settings.model], program.crc, player.machine.save(), { ...settings, name: program.name }),
    knows: (machine) => Object.values(MACHINES).includes(machine),
    async openMoment(bytes, { machine, program: crc, note: given }, text) {
      if (mine()?.program.crc !== crc) {
        const own = shelf.find((one) => one.crc === crc), entry = desk.recent.find((one) => one.crc === crc);
        if (!own && !entry) throw new MomentError(`This moment belongs to ${given?.name ?? 'another game'}. Open that game first, and then this file.`);
        await (own ? own.open() : kind.openCard(entry)); // with what its cartridge keeps, so that there is a way back to that
        if (mine()?.program.crc !== crc) return; // something else was opened meanwhile
      }
      const session = mine(), { cartridge } = session;
      const next = again({ ...session, settings: { ...session.settings, model: machine === MACHINES.color ? 'color' : 'first' } }, null);
      next.player.load(unpack(bytes, machine, crc, next.player.machine.save()));
      const changes = saveBattery(cartridge, 0) && !same(cartridge.ram, next.cartridge.ram);
      desk.replace(next, changes ? text.replace(/\.$/, ', with the save on its cartridge from that time.') : text);
    },
  };
  return kind;
}
