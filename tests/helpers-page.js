import { after } from 'node:test';
import { JSDOM, VirtualConsole } from 'jsdom';
import { createCanvas } from '@napi-rs/canvas';
import { IDBFactory } from 'fake-indexeddb';
import { buildPage } from '../tools/build.mjs';
import { assemble } from '../src/chip8/assembler.js';
import { makeRom } from './helpers-cartridge.js';

export const rom = (source) => assemble(source).bytes;
/** Counts frames in V0 and shows them, and beeps while key 5 is held. */
export const COUNTER = `
start:  LD   V1, DT
        SE   V1, 0
        JP   start
        LD   V1, 1
        LD   DT, V1
        ADD  V0, 1
        CLS
        LD   F, V0
        DRW  V2, V2, 5
        LD   V3, 5
        SKNP V3
        CALL beep
        JP   start
beep:   LD   V4, 4
        LD   ST, V4
        RET`;

/**
 * A game that fills the screen with one shade. It is kept on the cartridge: A sets
 * 3 and B sets 1. RIGHT shows 2 while it is held, and START runs into a byte that is
 * no instruction.
 */
const SHADES = [
  0x3e, 0x0a, 0xea, 0x00, 0x00, //       switch the RAM of the cartridge on
  0x3e, 0x20, 0xe0, 0x00, 0xf0, 0x00, // loop: look at the directions
  0x2f, 0xe6, 0x01, //                   RIGHT
  0x28, 0x06,
  0x3e, 0x02, 0xe0, 0x47, 0x18, 0xef, // held: shade 2, and loop
  0xfa, 0x00, 0xa0, 0xe0, 0x47, //       else the shade on the cartridge
  0x3e, 0x10, 0xe0, 0x00, 0xf0, 0x00, // look at the other buttons
  0x2f, 0xe6, 0x0f, 0x28, 0xdf, //       none: loop
  0x47, 0xcb, 0x58, 0x28, 0x01, 0xd3, // START: a byte that is no instruction
  0xcb, 0x40, 0x3e, 0x03, 0x20, 0x06, // A: shade 3
  0xcb, 0x48, 0x28, 0xcf, 0x3e, 0x01, // B: shade 1; SELECT: loop
  0xea, 0x00, 0xa0, 0x18, 0xc8,
];
/** A game that is blue, and red while A is held, on a Color. */
const COLOURS = [
  0x3e, 0x10, 0xe0, 0x00, 0xf0, 0x00, 0x2f, 0xe6, 0x01, // loop: A
  0x28, 0x05, 0x01, 0x1f, 0x00, 0x18, 0x03, //             held: red
  0x01, 0x00, 0x7c, //                                     else blue
  0x3e, 0x80, 0xe0, 0x68, 0x79, 0xe0, 0x69, 0x78, 0xe0, 0x69, 0x18, 0xe1, // the first colour, and loop
];
/** A game that plays one tone for the right ear only. */
const TONE = [
  0x3e, 0x01, 0xe0, 0x25, 0x3e, 0x80, 0xe0, 0x11, 0x3e, 0xf0, 0xe0, 0x12, 0x3e, 0x00, 0xe0, 0x13, 0x3e, 0x87, 0xe0, 0x14, 0x18, 0xfe,
];
const gameWith = (program, usual) => (more = {}) => makeRom({ ...usual, ...more, bytes: { 0x0100: [0x00, 0xc3, 0x50, 0x01], 0x0150: program, ...usual.bytes, ...more.bytes } });
export const shades = gameWith(SHADES, { title: 'SHADES', type: 0x03, ramCode: 2 });
export const colours = gameWith(COLOURS, { title: 'COLOURS', bytes: { 0x0143: 0x80 } }); // for both machines
export const tone = gameWith(TONE, { title: 'TONE' });

const html = buildPage();
const windows = [];
after(() => { for (const window of windows) window.close(); }); // or their timers keep the tests from ending
/** Counts turns of the work that waits, not milliseconds, so a busy computer changes nothing. */
async function turns() {
  for (let i = 0; i < 12; i++) {
    await new Promise((done) => setTimeout(done, 0));
    for (let k = 0; k < 8; k++) await new Promise((done) => setImmediate(done));
  }
}

/** The sound of a browser, which writes down what it is given. */
function fakeAudio(page) {
  return class {
    constructor() { this.sampleRate = 48000; this.state = 'running'; this.destination = {}; page.audio = this; this.gains = []; this.heard = []; }
    get currentTime() { return page.now() / 1000; }
    createGain() { const node = { gain: { value: 1 }, connect() {} }; this.gains.push(node); return node; }
    createBuffer(ears, length, rate) { return { ears: [], duration: length / rate, copyToChannel(samples, ear) { if (ear >= ears || samples.length !== length) throw new Error('no such ear'); this.ears[ear] = samples; } }; }
    createBufferSource() { const { heard } = this; return { connect() {}, start(when) { heard.push({ when, samples: this.buffer.ears[0], right: this.buffer.ears[1], duration: this.buffer.duration }); } }; }
    resume() {}
  };
}

/**
 * Opens the built page in jsdom, with a canvas that really draws, a store like
 * that of a browser and a clock that the test moves. jsdom runs the page but
 * does not lay it out. `browser` is what stays when a page is closed.
 */
export async function openPage({ width = 1100, height = 600, browser = new IDBFactory(), time = Date.UTC(2026, 11, 28, 3) } = {}) {
  const errors = [], downloads = [], waiting = new Map(), surfaces = new WeakMap();
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(e));
  virtualConsole.on('error', (e) => errors.push(e));
  let frames = 0, now = 0;
  const page = { errors, downloads, browser, now: () => now };
  const { window } = new JSDOM(html, {
    runScripts: 'dangerously', url: 'file:///C:/Users/x/pocket-emulators.html', virtualConsole,
    beforeParse(w) {
      w.HTMLCanvasElement.prototype.getContext = function () {
        const { width: columns, height: rows } = this, old = surfaces.get(this);
        if (old?.width !== columns || old?.height !== rows) surfaces.set(this, createCanvas(columns, rows)); // a new size makes it empty
        return surfaces.get(this).getContext('2d');
      };
      w.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width, height });
      w.requestAnimationFrame = (f) => { waiting.set(++frames, f); return frames; };
      w.cancelAnimationFrame = (id) => waiting.delete(id);
      w.performance.now = () => now;
      w.Date.now = () => time + now;
      w.structuredClone ??= structuredClone;
      w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
      w.PointerEvent ??= w.MouseEvent;
      w.AudioContext = fakeAudio(page);
      Object.defineProperty(w, 'indexedDB', { get() {
        if (!browser) throw new w.DOMException('denied', 'SecurityError');
        return browser;
      } });
      const blobs = new Map();
      w.URL.createObjectURL = (blob) => { blobs.set(`blob:${blobs.size}`, blob); return `blob:${blobs.size - 1}`; };
      w.URL.revokeObjectURL = () => {};
      w.HTMLAnchorElement.prototype.click = function () { downloads.push({ name: this.download, blob: blobs.get(this.href) }); };
    },
  });
  windows.push(window);
  const { document } = window, $ = (id) => document.getElementById(id);
  const tick = (ms) => { now += ms; const all = [...waiting.values()]; waiting.clear(); for (const f of all) f(now); };
  const settle = async () => { await turns(); tick(0); if (errors.length) throw errors[0]; };
  const run = async (count) => { for (let i = 0; i < count; i++) tick(1000 / 60); await settle(); };
  const key = (type) => (code, more = {}) => {
    const event = new window.KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true, ...more });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  };
  const read = (blob, how) => new Promise((done) => { const reader = new window.FileReader(); reader.onload = () => done(reader.result); reader[how](blob); });
  Object.assign(page, {
    window, document, $, tick, settle, run,
    down: key('keydown'), up: key('keyup'),
    type: async (code) => { page.down(code); await run(3); page.up(code); await run(3); },
    click: async (id) => { (typeof id === 'string' ? $(id) : id).click(); await settle(); },
    pointer: (id, type) => { const event = new window.Event(`pointer${type}`, { bubbles: true }); event.pointerId = 1; (typeof id === 'string' ? $(id) : id).dispatchEvent(event); },
    set: async (id, value, type = 'change') => { const e = $(id); if (typeof value === 'boolean') e.checked = value; else e.value = value; e.dispatchEvent(new window.Event(type, { bubbles: true })); await settle(); },
    open: async (bytes, name = 'Counter.ch8') => {
      Object.defineProperty($('file'), 'files', { configurable: true, value: [new window.File([bytes], name)] });
      $('file').dispatchEvent(new window.Event('change'));
      await settle();
    },
    drop: async (bytes, name) => {
      const event = new window.Event('drop', { bubbles: true, cancelable: true });
      event.dataTransfer = { files: bytes ? [new window.File([bytes], name)] : [] };
      document.body.dispatchEvent(event);
      await settle();
      return event;
    },
    /** The page is closed. */
    leave: async () => { window.dispatchEvent(new window.Event('pagehide')); await settle(); },
    write: async (source) => { $('source').value = source; $('source').dispatchEvent(new window.Event('input')); await new Promise((done) => setTimeout(done, 300)); await settle(); },
    shown: (id) => { for (let e = $(id); e; e = e.parentElement) if (e.hidden) return false; return true; },
    text: (id) => (page.shown(id) ? $(id).textContent.replace(/\s+/g, ' ').trim() : ''),
    note: () => page.text('note-text'),
    cards: (id = 'shelf') => [...$(id).querySelectorAll('.card')],
    card: async (name, id = 'shelf') => { page.cards(id).find((card) => card.querySelector('b').textContent === name).querySelector('button').click(); await settle(); },
    /** The colour of a dot of the picture, or of another canvas. */
    colour: (x, y, canvas = $('screen')) => [...surfaces.get(canvas).getContext('2d').getImageData(x, y, 1, 1).data],
    /** A register as the debugger shows it, or a fact like Frame. */
    register: (name) => {
      const { tab } = document.body.dataset;
      for (const one of ['debugger', tab]) $(`tab-${one}`).click(); // which shows the newest values
      const row = [...document.querySelectorAll('.value')].find((one) => one.firstChild.textContent.split(' ')[0] === name);
      return row.lastChild.value ?? row.lastChild.textContent;
    },
    listed: () => [...$('listing').querySelectorAll('button')].map((row) => row.textContent),
    handed: async (how = 'readAsArrayBuffer') => { const result = await read(downloads.at(-1).blob, how); return how === 'readAsText' ? result : new Uint8Array(result); },
  });
  await settle();
  return page;
}
/** A page that plays the counter with the debugger open. */
export async function counting(options) {
  const page = await openPage(options);
  await page.open(rom(COUNTER));
  await page.click('tab-debugger');
  await page.run(20);
  return page;
}
