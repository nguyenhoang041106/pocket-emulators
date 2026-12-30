# Progress

The work is done in three batches. After each one it stops.

## Batch 1: CHIP-8 (done, version 0.1.0)

- [x] CHIP-8, SUPER-CHIP, SUPER-CHIP on the HP48 and XO-CHIP, with each disagreement as a setting
- [x] Sound: the beep, and the sampled sound of the XO-CHIP
- [x] Going back in time, saved moments, moments as files
- [x] Assembler, disassembler, and a guess at the machine
- [x] Six programs of its own
- [x] The page: shelf, player, debugger, editor, guide
- [x] A second CHIP-8 to compare with, and tests of the built page: 221 tests

## Batch 2: Game Boy and Game Boy Color (next)

- [ ] Start from the finished Game Boy emulator (its own folder stays as it is)
- [ ] The Color hardware: double speed, more memory, copying to video memory, colour palettes, priorities
- [ ] Colours for the old Game Boy games
- [ ] Sound with all four channels
- [ ] The page plays `.gb` and `.gbc` files, with saves
- [ ] Compare the picture and the sound with other emulators

## Batch 3: finish (after that)

- [ ] Debugger and going back in time for the Game Boy
- [ ] A demo cartridge of its own, so the page can show a Game Boy program without any game file
- [ ] Guide, last review, version 1.0.0

## Decisions

- One page for all machines, so the player, the saved moments and the debugger are shared.
- Sound is in. The earlier Game Boy emulator left it out, but a beep is part of CHIP-8, and one that can be switched off costs nothing.
- The softening of flicker is on at first, because many CHIP-8 games erase and draw everything in every frame. A paused picture is always exact.
- No games and no test programs of other people are included.

## Known limits

- The speed of CHIP-8 programs cannot be known from a file. The usual speed of the machine is used until the person changes it.
- MEGA-CHIP, CHIP-8X and other rare relatives are not supported.
- Not compared with another person's CHIP-8 emulator or with the public test programs.
- Tried in Chromium only. Sound was checked as numbers and not by ear.
