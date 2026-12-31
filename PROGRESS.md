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

## Batch 2: Game Boy and Game Boy Color (done, version 0.2.0)

- [x] The finished Game Boy emulator as the start (its own folder stays as it is)
- [x] The Color hardware: double speed, more memory, both ways of copying to the picture memory, palettes, priorities
- [x] Sound with all four channels, for both machines
- [x] Colours for games of the first Game Boy, and two tones for Color games
- [x] The page plays `.gb` and `.gbc` files: saves of the cartridge, `.sav` files, saved moments, a list of opened games
- [x] Picture and sound compared with mGBA and Gambatte
- [x] What is saved just before the page is closed is kept: the page closes every write at once
- [x] Tests: 881 in all
- [x] Tried in Chromium at eight window sizes, with a program that keeps everything busy: 60 pictures a second, 3 ms of work for each, no gap in the sound

## Batch 3: finish (after that)

- [ ] Debugger and going back in time for the Game Boy
- [ ] A demo cartridge of its own, so the page can show a Game Boy program without any game file
- [ ] Guide, last review, version 1.0.0

## Decisions

- One page for all machines, so the player, the saved moments and the debugger are shared.
- Sound is in. The earlier Game Boy emulator left it out, but a beep is part of CHIP-8, and one that can be switched off costs nothing.
- The Game Boy and the CHIP-8 share one page, but each has its own side of it (`src/app/games.js` and `src/app/programs.js`). What both need is in `src/app/main.js`.
- An old game always runs on the first Game Boy, with colours that the person chooses. The Color's own way of colouring old games is left out, because its table of games belongs to the original's start program.
- A game for both machines starts on the Color, and the page offers the other one.
- Loading a saved moment also brings back the save on the cartridge from that time, as on other emulators. The page says so and offers the way back.
- The sound decides the pace of nothing: the game follows the clock on the wall, and the sound is stretched by at most half a hundredth to stay 50 ms ahead.
- The softening of flicker is on at first, because many CHIP-8 games erase and draw everything in every frame. A paused picture is always exact.
- No games and no test programs of other people are included.

## Where the emulators disagree

Found with the programs in `tools/compare`. Neither side was checked on a real Game Boy.

- **Mode changes.** Gambatte lets the picture chip change its mode, and lock its memory, one machine cycle later in relation to the line number than mGBA and this emulator. At double speed its line number also changes one cycle later.
- **Colour memory** cannot be reached while a line is being drawn, here and in Gambatte. mGBA allows it.
- **Copying during the breaks between lines.** Started a second time within the same break, it moves another block here and in mGBA, but not in Gambatte. With changes of speed in between, 16 of 300 random programs differ from Gambatte.
- **A PUSH instruction** writes at another moment than in mGBA in 4 of 1,042,000 cases. The result is the same.
- **Sound.** Tones, waves, lengths and volumes are the same as in Gambatte, with less than 0.1 % left over. Three things differ. Here a channel that is off stands still, while it runs on in Gambatte. Here the noise begins anew with each start, while there its clock runs on. And even levels fade away here at a little more than twice the pace. So noise, and mixtures with it, sound alike but are not the same number for number: 15 of 40 random mixtures of all four channels differ by more than 2 %.

## Known limits

Game Boy:

- No commercial game and no public test program was run, only made-up programs.
- No cable between machines, no infrared light, no camera, no movement sensor, no rumble, no Super Game Boy.
- Cartridge chips other than MBC1, MBC2, MBC3 and MBC5 are refused with a message.
- On the first Game Boy, starting the third channel again while it plays can damage its memory. That is not copied.
- The start picture of the original is not shown. Games start right away.

CHIP-8:

- The speed of CHIP-8 programs cannot be known from a file. The usual speed of the machine is used until the person changes it.
- MEGA-CHIP, CHIP-8X and other rare relatives are not supported.
- Not compared with another person's CHIP-8 emulator or with the public test programs.

Both:

- Tried in Chromium only, and not on Windows. Sound was checked as numbers and not by ear.
