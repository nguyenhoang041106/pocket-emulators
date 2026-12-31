# Pocket emulators

Emulators of old small machines in one offline browser page: the CHIP-8 of 1977 with its successors, the Game Boy, and the Game Boy Color, with sound.

**No commercial games are included, and the page never downloads anything.** The six CHIP-8 programs and the Game Boy game on the shelf were written for this project. For any other game you need files of your own.

## Play

Open `pocket-emulators.html` by double-clicking it. Click a program on the shelf, or open a file of your own (`.gb` and `.gbc` for the Game Boy, `.ch8`, `.c8`, `.sc8` and `.xo8` for the CHIP-8). The tab **Guide** explains the rest.

| Key | Game Boy | CHIP-8 |
| --- | --- | --- |
| Arrow keys | The control cross | The keys that most games steer with |
| X, Z | A and B | two of the sixteen keys |
| Enter, Space | Start and Select | Space: the key 6 |
| 1 to 4, Q to R, A to F, Z to V | 1 to 4 choose a slot | The sixteen keys, by their place |
| P, M | Pause, sound off and on | the same |
| G (held) | Up to eight times as fast | the same |
| K, L | Save and load the moment in the chosen slot | the same |
| Backspace (held) | Go back in time | the same |
| F10, F9, F8 | One instruction on, one back, one with its whole subroutine | the same |

## Game Boy and Game Boy Color

- **Both machines.** Games made for both can run on either. Games for the first Game Boy get one of six sets of colours, half of them with other colours for the sprites.
- **The Color hardware**: double speed, the additional memory, 32,768 colours in 16 palettes, and both ways of copying to the picture memory.
- **Sound** with all four channels, for two ears.
- **Cartridges** without a chip and with MBC1, MBC2, MBC3 (with its clock) and MBC5.
- **Saves of the game itself**, kept in the browser, and as `.sav` files that go to other emulators and back. The clock of a cartridge goes on while the page is closed.
- **Saved moments** in four slots for each game, and as files.
- **Going back in time**, by holding a key or by single instructions, up to three minutes. The save on the cartridge goes back too.
- **A debugger**: the program as text, breakpoints, steps in both directions, registers that can be changed, the memory, the tiles and the palettes.
- **Firefly Meadow**, a small game of its own with music, for both machines: a jar, a summer night, and one minute to catch what glows. It is written in Game Boy assembly (`src/gameboy/programs/firefly.js`), and `src/gameboy/assembler.js` turns it into a cartridge when the page opens.

It does not have the cable between two machines, the infrared light, the camera, or cartridges with a movement sensor. An old game always runs on the first Game Boy, so the colours that a real Game Boy Color would give it are not copied. Firefly Meadow leaves out the logo that a real Game Boy looks for in every cartridge, because the logo is not ours to copy. So a real one would refuse to start it.

## CHIP-8

Four machines, which disagree about some instructions, as the real ones did:

| Machine | What it has |
| --- | --- |
| CHIP-8 | 64 by 32 dots, 4 KB, a beep |
| SUPER-CHIP | 128 by 64 dots, scrolling, large sprites |
| SUPER-CHIP on the HP48 | the same with the oddities of the calculator |
| XO-CHIP | four colours, 64 KB, sampled sound |

A file does not say which machine it is for. The page guesses from the instructions that the program can reach, and every choice can be changed: the machine, each disagreement on its own, and the speed.

Around them:

- **Going back in time**, by holding a key or by single instructions, up to ten minutes
- **Saved moments** in four slots for each program, and as files
- **A debugger**: the program as text, breakpoints, steps in both directions, registers that can be changed, the memory and the sprite at I
- **An editor** with an assembler that shows mistakes while you type. Any program can be turned back into text and changed.
- **Three games and three small programs**: Worm, Wall, Meteors, Lanterns, Weave and Keypad

## How it is built

Plain JavaScript without any library in the page. `src/gameboy` holds the Game Boy, `src/chip8` the CHIP-8 machines and their language, `src/shared` what both use, and `src/app` the page. There, `main.js` has what is common, `games.js` the side of the Game Boy and `programs.js` that of the CHIP-8. `tools/build.mjs` puts all of it into one HTML file.

The Game Boy goes on by whole instructions, and everything else in it (picture, sound, timer, copying) follows with every single memory access, so games that change the picture in the middle of a line work.

A machine is an ordinary object that depends only on its program, its settings and the keys it is given. So the same keys always lead to the same picture. Going back uses this: a whole moment is kept now and then, and the way from there is played again.

```
npm install     # only for the tests
npm test
npm run build
```

## How it is tested

960 tests, which need one to two minutes.

The Game Boy:

- every instruction with its time, and each part of the hardware on its own, on both machines
- the picture against two emulators written by others: mGBA (first Game Boy, 200 random programs, no dot different) and Gambatte (Color, 3,000 random programs with 69 million dots, no dot different)
- the processor, memory chips, interrupts, saves and the Color hardware against mGBA, and the sound against Gambatte. `tools/compare` has the programs for this, and PROGRESS.md the few cases in which the emulators disagree.
- Firefly Meadow for longer than a whole game, on both machines, against mGBA and Gambatte: all 32 pictures that were compared are the same in every dot, and the memory of the game in every byte
- the built page with small games made up by the tests

The CHIP-8:

- every instruction on every machine, with the cases in which the machines differ
- all four machines against a second CHIP-8, written separately and as plainly as possible for this purpose: 400 random programs for each machine, compared after every instruction
- all 65,536 possible instructions, and programs of random bytes, turned into text and back
- the three games, played by small test players
- the built page in jsdom, with a real canvas: every button, key, file and setting

The CHIP-8 was not compared with another person's emulator or with the public test programs. **The Game Boy has not run a commercial game or a public test program**, only programs made for this project.

## License

MIT
