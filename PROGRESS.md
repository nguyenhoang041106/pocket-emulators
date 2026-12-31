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
- [x] Tests: 887 in all
- [x] Tried in Chromium at eight window sizes, with a program that keeps everything busy: 60 pictures a second, 3 ms of work for each, no gap in the sound

## Batch 3: finish (done, version 1.0.0)

- [x] Going back in time for the Game Boy: up to three minutes, twice as fast as it came, and the save on the cartridge goes along
- [x] A debugger for the Game Boy: the program as text, breakpoints that know the banks, steps in both directions, registers, memory, tiles, palettes
- [x] An assembler for the Game Boy, and Firefly Meadow, a game of its own written with it. A test player plays it from the title to the end.
- [x] Firefly Meadow runs the same on mGBA and Gambatte, dot for dot (`tools/compare/firefly.mjs`)
- [x] Guide and README, and a last review. Small mistakes were planted in the new code to see whether the tests notice them.
- [x] Registers can be read on narrow screens, too
- [x] Tests: 960 in all
- [x] Tried in Chromium at seven to eight window sizes: 59 to 60 pictures a second, also with the debugger open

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
- Going back keeps ten moments for each second, of which only the parts that changed are new. Three minutes are the limit for the Game Boy, and ten for the CHIP-8, which is much smaller.
- The assembler for the Game Boy is not offered in the editor. It knows what Firefly Meadow needs: a cartridge of 32 KB without banks.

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
- Firefly Meadow lacks the logo that a real Game Boy asks for, so a real one would not start it.
- "Fast" goes only as fast as the computer can. In the container it was built in, that was about four times instead of eight.
- When the computer is so busy that a picture takes longer than 12 ms, up to 50 ms of the game are left for the next pictures, so that the sound has no gap. On a computer that is too slow for longer than that, the game runs slower and the sound breaks up. Measured in a container without a sound card, so it still has to be heard on a real computer.

CHIP-8:

- The speed of CHIP-8 programs cannot be known from a file. The usual speed of the machine is used until the person changes it.
- MEGA-CHIP, CHIP-8X and other rare relatives are not supported.
- Not compared with another person's CHIP-8 emulator or with the public test programs.

Both:

- Tried in Chromium only, and not on Windows. Sound was checked as numbers and not by ear.
