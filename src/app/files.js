import { isMoment } from '../shared/moment.js';

/** Something the person can do nothing with. The message is meant for them. */
export class FileError extends Error {}

const LARGEST = 0x10000 - 0x200; // program
const LONGEST = 1_000_000; // source text
const LARGEST_GAME = 16 * 1024 * 1024; // twice as much as any cartridge can hold

const GAMES = ['gb', 'gbc', 'cgb', 'sgb'], SAVES = ['sav', 'srm'], SOURCES = ['asm', 'txt', 's', 'c8s', 'src'];

/** What a file is: a CHIP-8 program, the source text of one, a Game Boy game, the save of its cartridge, or a saved moment. */
export function kindOf(name, bytes) {
  const ending = (/\.([^.]*)$/.exec(name)?.[1] ?? '').toLowerCase();
  if (isMoment(bytes)) return 'moment';
  if (ending === 'zip' || (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4)) throw new FileError('This is a ZIP file. Please unpack it first, and open the file inside.');
  if (ending === '8o') throw new FileError('This is source text for Octo, which has a language of its own. Export the program from Octo as .ch8, and open that.');
  if (bytes.length === 0) throw new FileError('This file is empty.');
  if (GAMES.includes(ending)) {
    if (bytes.length > LARGEST_GAME) throw new FileError('This file is too large for a Game Boy game.');
    return 'game';
  }
  if (SAVES.includes(ending)) return 'save';
  const isSource = SOURCES.includes(ending);
  if (bytes.length > (isSource ? LONGEST : LARGEST)) throw new FileError('This file is too large for a CHIP-8 program.');
  return isSource ? 'source' : 'program';
}

/** A file name that every system accepts. */
export const fileName = (name, ending) => `${name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^[.\s]+/, '') || 'program'}${ending}`;
export const withoutEnding = (name) => name.replace(/\.[^.]*$/, '') || name;

export function download(name, content) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

export function readBytes(file) {
  return new Promise((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(new Uint8Array(reader.result));
    reader.onerror = () => failed(new FileError('This file could not be read.'));
    reader.readAsArrayBuffer(file);
  });
}
