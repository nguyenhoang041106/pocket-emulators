# Pocket emulators

Emulators of old small machines in one offline browser page. This version plays programs for the CHIP-8 of 1977 and its successors. Game Boy and Game Boy Color come next.

**No commercial games are included, and the page never downloads anything.** The six programs on the shelf were written for this project.

## Play

Open `pocket-emulators.html` by double-clicking it. Click a program on the shelf, or open a file of your own (`.ch8`, `.c8`, `.sc8`, `.xo8`). The tab **Guide** explains the rest.

| Key | What it does |
| --- | --- |
| 1 to 4, Q to R, A to F, Z to V | The sixteen keys, by their place |
| Arrow keys, Space | The keys that most games steer with |
| P | Pause |
| Backspace (held) | Go back in time |
| G (held) | Eight times as fast |
| K, L | Save and load the moment in the chosen slot |
| M | Sound off and on |
| F10, F9, F8 | One instruction on, one back, one with its whole subroutine |

## What works now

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

Plain JavaScript without any library in the page. `src/chip8` holds the machines and their language, `src/shared` what the Game Boy will use as well, and `src/app` the page. `tools/build.mjs` puts all of it into one HTML file.

A machine is an ordinary object that depends only on its program, its settings and the keys it is given. So the same keys always lead to the same picture. Going back uses this: a whole moment is kept now and then, and the way from there is played again.

```
npm install     # only for the tests
npm test
npm run build
```

## How it is tested

- every instruction on every machine, with the cases in which the machines differ
- all four machines against a second CHIP-8, written separately and as plainly as possible for this purpose: 400 random programs for each machine, compared after every instruction
- all 65,536 possible instructions, and programs of random bytes, turned into text and back
- the three games, played by small test players
- the built page in jsdom, with a real canvas: every button, key, file and setting

It was not compared with another person's emulator or with the public CHIP-8 test programs.

## License

MIT
