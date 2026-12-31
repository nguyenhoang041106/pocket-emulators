export const FIREFLY = String.raw`; FIREFLY MEADOW
; Catch the fireflies with your jar, but only while they glow. You have a minute.
; The best result stays on the cartridge.
;
; It runs on both machines: in four shades, and in colour on the Color.

; --- What the numbers mean ------------------------------------------------------

FLIES    = 6            ; the first one is golden, faster and counts three times
FLY      = 8            ; bytes for each of them
MINUTE   = 0x60         ; seconds, written so that the digits can be shown
STEP     = 12           ; frames for one note
LENGTH   = 64           ; notes until the music begins again

MAP      = 0x9800       ; the picture while playing, with the bar in its first two rows
MAP_TEXT = 0x9C00       ; the same picture with words on it
SCENE    = 2            ; the row where the meadow begins, below the bar
WIDTH    = 20
HEIGHT   = 18

SHOW_MAP  = 0b10110111  ; LCDC while playing: the bar is the window
WITH_TEXT = 0b10011111  ; and with the words, without the bar

RIGHT = 0               ; bits of the buttons
LEFT  = 1
UP    = 2
DOWN  = 3
START = 7

GLOW  = 2               ; tiles of the sprites
DARK  = 6
SPARK = 10

; --- The cartridge begins ---------------------------------------------------------

          org  0x40             ; sixty times a second, when the picture is done
          push af
          ld   a, 1
          ldh  [is_new], a
          pop  af
          reti

          org  0x100
          nop
          jp   begin

          org  0x134
          db   "FIREFLY MEADOW", 0
          db   0x80             ; it knows the Color
          db   0, 0, 0
          db   0x03             ; a chip, RAM and a battery
          db   0                ; 32 KB
          db   2                ; 8 KB of RAM
          db   1, 0, 0
          db   0x73             ; without this sum a real Game Boy would not start

          org  0x150
begin:    di
          ld   sp, 0xDFFF
          sub  0x11             ; the Color says so in A
          ld   b, a
          call dark_screen
          xor  a
          ld   hl, 0xC000
          ld   de, 0x1000
          call fill
          ld   a, b
          or   a
          jr   nz, .first
          ld   a, 1
          ld   [is_color], a
          call colours
.first:   ld   hl, copy_routine ; objects can only be copied from up there
          ld   de, copy_objects
          ld   bc, copy_end - copy_routine
          call copy
          call load_tiles
          call load_scene
          call load_best
          call start_sound
          ld   hl, seed
          ld   [hl], 77
          call new_flies
          ld   a, 0b00011011    ; the night is dark: 0 is black and 3 is light
          ldh  [BGP], a
          ld   a, 0b00011000
          ldh  [OBP0], a
          ld   a, 0b01101000
          ldh  [OBP1], a
          ld   a, SCENE * 8
          ldh  [SCY], a
          xor  a
          ldh  [SCX], a
          ld   a, 133           ; the bar is 11 dots high
          ldh  [WY], a
          ld   a, 7
          ldh  [WX], a
          xor  a
          ldh  [IF], a
          inc  a
          ldh  [IE], a
          ld   a, WITH_TEXT
          ldh  [LCDC], a
          ei

; --- The title, the game and its end ----------------------------------------------

title:    ld   hl, title_words
          call say_all
.wait:    call frame
          call move_flies
          ld   a, [pressed]
          bit  START, a
          jr   z, .wait

play:     ld   hl, seed         ; the time of the press makes every game different
          ldh  a, [DIV]
          xor  [hl]
          ld   [hl], a
          xor  a
          ld   [score], a
          ld   a, MINUTE
          ld   [seconds], a
          ld   a, 60
          ld   [frames], a
          ld   a, 72
          ld   [jar_x], a
          ld   a, 88
          ld   [jar_y], a
          call new_flies
          call frame
          call bar
          ld   a, SHOW_MAP
          ldh  [LCDC], a
.loop:    call frame
          call bar
          call move_flies
          call move_jar
          call catch
          ld   hl, frames
          dec  [hl]
          jr   nz, .loop
          ld   [hl], 60
          ld   a, [seconds]
          sub  1
          daa
          ld   [seconds], a
          jr   nz, .loop

over:     call show_flies       ; the jar goes away
          ld   hl, over_words
          call say_all
          ld   a, [best]
          ld   b, a
          ld   a, [score]
          cp   b
          jr   z, .not_better
          jr   c, .not_better
          ld   [best], a
          call save_best
          ld   hl, better_words
          call say
.not_better:
          call sound_end
          call frame
          ld   hl, MAP_TEXT + (SCENE + 6) * 32 + 12
          ld   a, [score]
          call number
          ld   hl, MAP_TEXT + (SCENE + 8) * 32 + 12
          ld   a, [best]
          call number
          ld   a, WITH_TEXT
          ldh  [LCDC], a
          ld   b, 60            ; so that nobody misses it in the heat of the game
.rest:    push bc
          call frame
          call move_flies
          pop  bc
          dec  b
          jr   nz, .rest
.wait:    call frame
          call move_flies
          ld   a, [pressed]
          bit  START, a
          jr   z, .wait
          jp   play

; --- Once in each frame -------------------------------------------------------------

; Waits for the next frame, and does what has to happen in every one. After it
; there is a short time in which the picture can be changed.
frame:    push bc
          push de
          push hl
          call music
          call read_buttons
          ld   hl, is_new
.wait:    halt
          nop
          ld   a, [hl]
          or   a
          jr   z, .wait
          ld   [hl], 0
          call copy_objects
          ld   hl, count
          inc  [hl]
          call twinkle
          pop  hl
          pop  de
          pop  bc
          ret

; Half of the time the large stars have longer rays.
twinkle:  ld   a, [count]
          and  31
          ret  nz
          ld   a, [count]
          and  32
          jr   z, .long
          xor  a
          jr   .draw
.long:    ld   a, 0b00010000
.draw:    ld   hl, 0x8000 + '*' * 16 + 2
          ld   [hl+], a
          ld   [hl], a
          ld   hl, 0x8000 + '*' * 16 + 10
          ld   [hl+], a
          ld   [hl], a
          ret

; held: the buttons that are down. pressed: those that were not down before.
read_buttons:
          ld   a, 0x20          ; the four ways
          call .half
          ld   b, a
          ld   a, 0x10          ; A, B, SELECT and START
          call .half
          swap a
          or   b
          ld   b, a
          ld   hl, held
          ld   a, [hl]
          cpl
          and  b
          ld   [pressed], a
          ld   [hl], b
          ld   a, 0x30
          ldh  [JOYP], a
          ret
.half:    ldh  [JOYP], a
          ldh  a, [JOYP]
          ldh  a, [JOYP]        ; the buttons need a moment
          ldh  a, [JOYP]
          cpl
          and  15
          ret

; --- The jar ---------------------------------------------------------------------------

move_jar: ld   a, [held]
          ld   b, a
          ld   a, [count]       ; one dot and two dots in turn
          and  1
          inc  a
          ld   d, a
          ld   hl, jar_x
          ld   c, 160 - 16
          bit  RIGHT, b
          call nz, more
          bit  LEFT, b
          call nz, less
          ld   hl, jar_y
          ld   c, 128 - 16
          bit  DOWN, b
          call nz, more
          bit  UP, b
          call nz, less
          ; The two halves are the same tiles, once from the left and once from the right.
          ld   hl, objects + 4
          ld   a, [jar_y]
          add  a, 16
          ld   d, a
          ld   a, [jar_x]
          add  a, 8
          ld   e, a
          ld   bc, 0x0000
          call object
          ld   a, e
          add  a, 8
          ld   e, a
          ld   bc, 0x0020
          call object
          ; What was caught glows in the jar.
          ld   hl, objects
          ld   a, [score]
          or   a
          ret  z
          ld   a, d
          add  a, 6
          ld   d, a
          ld   a, e
          sub  4
          ld   e, a
          ld   bc, GLOW * 256 + 1
          jp   object

more:     ld   a, [hl]          ; D dots on, up to C
          add  a, d
          cp   c
          jr   c, .fits
          ld   a, c
.fits:    ld   [hl], a
          ret
less:     ld   a, [hl]          ; and back
          sub  d
          jr   nc, .fits
          xor  a
.fits:    ld   [hl], a
          ret

; Puts an object at HL: D and E are its place, B the tile and C how it is drawn.
object:   ld   a, d
          ld   [hl+], a
          ld   a, e
          ld   [hl+], a
          ld   a, b
          ld   [hl+], a
          ld   a, c
          ld   [hl+], a
          ret

; --- The fireflies -----------------------------------------------------------------------

; Each has FLY bytes: X, Y, the way in X and in Y, frames until it turns, frames
; until its light changes, and its state: 0 dark, 1 glowing, 2 just caught.

new_flies:
          ld   hl, flies
          ld   b, FLIES
.next:    push hl
          call place
          pop  hl
          ld   de, FLY
          add  hl, de
          dec  b
          jr   nz, .next
          ret

; Gives the firefly at HL a new place, dark.
place:    call random
          and  127
          add  a, 12
          ld   [hl+], a         ; X
          call random
          and  63
          add  a, 24
          ld   [hl+], a         ; Y
          xor  a
          ld   [hl+], a
          ld   [hl+], a
          inc  a
          ld   [hl+], a         ; it chooses a way at once
          call random
          and  127
          add  a, 60
          ld   [hl+], a
          ld   [hl], 0
          ret

move_flies:
          ld   hl, flies
          ld   b, FLIES
.next:    push hl
          call move_fly
          pop  hl
          ld   de, FLY
          add  hl, de
          dec  b
          jr   nz, .next
show_flies:
          ld   hl, objects      ; without the jar, unless it is drawn again
          ld   b, 12
          xor  a
.hide:    ld   [hl+], a
          dec  b
          jr   nz, .hide
          ld   de, flies
          ld   b, FLIES
.show:    push bc
          push de
          call show_fly
          pop  de
          ld   a, e
          add  a, FLY
          ld   e, a
          pop  bc
          dec  b
          jr   nz, .show
          ret

move_fly: push hl
          ld   de, 5
          add  hl, de
          dec  [hl]             ; the light
          jr   nz, .turn
          inc  hl
          ld   a, [hl-]         ; the state
          cp   2
          jr   nz, .change
          pop  hl               ; the sparks are over, and it comes again somewhere else
          jp   place
.change:  xor  1                ; dark to glowing and back
          ld   c, 110           ; it is dark for longer
          jr   z, .time
          ld   c, 32
.time:    inc  hl
          ld   [hl-], a
          call random
          and  63
          add  a, c
          ld   [hl], a
.turn:    pop  hl
          push hl
          ld   de, 4
          add  hl, de
          dec  [hl]
          jr   nz, .fly
          call random
          and  31
          add  a, 16
          ld   [hl-], a
          call random_way
          ld   [hl-], a
          call random_way
          ld   [hl], a
.fly:     pop  hl
          ld   a, b             ; the golden one moves in every frame, the others in every other one
          cp   FLIES
          jr   z, .move
          ld   a, [count]
          xor  b
          and  1
          ret  nz
.move:    ld   d, h
          ld   e, l
          inc  de
          inc  de
          ld   c, 152           ; the largest X
          call .along
          inc  de
          inc  hl
          ld   c, 116           ; and the largest Y
.along:   ld   a, [de]
          add  a, [hl]
          cp   c
          jr   nc, .back
          cp   2
          jr   c, .back
          ld   [hl], a
          ret
.back:    ld   a, [de]          ; at the edge it turns around
          cpl
          inc  a
          ld   [de], a
          ret

; -1, 0 or 1
random_way:
          call random
          and  3
          jr   z, random_way
          sub  2
          ret

; Draws the firefly at DE into the objects at HL.
show_fly: ld   a, [de]
          add  a, 8
          ld   c, a
          inc  de
          ld   a, [de]
          add  a, 16
          ld   [hl+], a
          ld   a, c
          ld   [hl+], a
          ld   a, e
          add  a, 5
          ld   e, a
          ld   a, [de]          ; the state
          ld   c, SPARK
          cp   2
          jr   z, .tile
          ld   c, DARK
          or   a
          jr   z, .tile
          ld   c, GLOW
.tile:    ld   a, [count]       ; the wings
          add  a, b
          rrca
          and  2
          add  a, c
          ld   [hl+], a
          ld   a, [de]
          or   a
          ld   c, 0x12          ; dark: the other shades, and palette 2
          jr   z, .way
          ld   a, b
          ld   c, 3             ; the first one is golden
          cp   FLIES
          jr   z, .way
          ld   c, 1
.way:     ld   a, c
          ld   [hl+], a
          ret

catch:    ld   hl, flies
          ld   b, FLIES
.next:    push hl
          ld   a, [jar_x]
          sub  2                ; how far it may stick out
          ld   c, a
          ld   a, [hl+]
          sub  c
          cp   13
          jr   nc, .no
          ld   a, [jar_y]
          sub  2
          ld   c, a
          ld   a, [hl+]
          sub  c
          cp   13
          jr   nc, .no
          inc  hl
          inc  hl
          inc  hl
          ld   d, h
          ld   e, l
          inc  de
          ld   a, [de]
          cp   1
          jr   nz, .no          ; dark ones cannot be seen well enough
          inc  a
          ld   [de], a
          ld   [hl], 20         ; frames of sparks
          ld   c, 1
          ld   a, b
          cp   FLIES
          jr   nz, .count
          ld   c, 3
.count:   ld   a, [score]
          add  a, c
          daa
          jr   nc, .fits
          ld   a, 0x99
.fits:    ld   [score], a
          call sound_catch
.no:      pop  hl
          ld   de, FLY
          add  hl, de
          dec  b
          jr   nz, .next
          ret

; A number that is hard to guess, in A.
random:   push hl
          push bc
          ld   hl, seed
          ld   a, [hl+]
          ld   h, [hl]
          ld   l, a
          ld   b, h
          ld   c, l
          add  hl, hl
          add  hl, hl
          add  hl, bc           ; five times
          ld   a, h
          add  a, c             ; and 256 times
          ld   h, a
          ld   bc, 113
          add  hl, bc
          ld   a, l
          ld   [seed], a
          ld   a, h
          ld   [seed + 1], a
          pop  bc
          pop  hl
          ret

; --- Words and numbers -----------------------------------------------------------------------

; Shows all words of a list on the map for words, after wiping the old ones away.
say_all:  push hl
          ld   de, scene + 2 * WIDTH
          ld   hl, MAP_TEXT + (SCENE + 2) * 32
          ld   b, 8             ; rows
.wipe:    push bc
          ld   c, WIDTH
          call line
          ld   bc, 32 - WIDTH
          add  hl, bc
          pop  bc
          dec  b
          jr   nz, .wipe
          pop  hl
.next:    ld   a, [hl]
          or   a
          ret  z
          call say
          jr   .next

; One entry of such a list: how many letters, where, and the letters.
say:      ld   a, [hl+]
          ld   c, a
          ld   a, [hl+]
          ld   e, a
          ld   a, [hl+]
          ld   d, a
          push hl
          push de
          ld   d, h
          ld   e, l
          pop  hl
          call line
          pop  hl
          ld   b, 0
          ld   a, [hl]
.skip:    inc  hl               ; to the next entry
          dec  c
          jr   nz, .skip
          ret

; Puts C tiles from DE to HL on the map, and then their palettes. HL and DE go on.
line:     push bc
          push de
          push hl
          call calm
.tiles:   ld   a, [de]
          inc  de
          ld   [hl+], a
          dec  c
          jr   nz, .tiles
          pop  hl
          pop  de
          pop  bc
          push bc
          ld   a, [is_color]
          or   a
          jr   z, .first
          push hl
          push bc
          ld   hl, row          ; they are looked up before, because the time is short
.look:    ld   a, [de]
          inc  de
          push hl
          call palette_of
          pop  hl
          ld   [hl+], a
          dec  c
          jr   nz, .look
          pop  bc
          pop  hl
          push de
          call calm
          ld   de, row
          ld   a, 1
          ldh  [VBK], a
.palettes:
          ld   a, [de]
          inc  de
          ld   [hl+], a
          dec  c
          jr   nz, .palettes
          xor  a
          ldh  [VBK], a
          pop  de
          pop  bc
          ret
.first:   ld   b, 0             ; only the addresses go on
          add  hl, bc
          ld   a, e
          add  a, c
          ld   e, a
          jr   nc, .done
          inc  d
.done:    pop  bc
          ret

; The palette for the tile in A.
palette_of:
          sub  ' '
          cp   16
          jr   c, .scene
          ld   a, 3             ; letters
          ret
.scene:   add  a, low(palettes)
          ld   l, a
          ld   a, high(palettes)
          adc  a, 0
          ld   h, a
          ld   a, [hl]
          ret

; Waits until the picture can be changed.
calm:     ldh  a, [LCDC]
          bit  7, a
          ret  z
          jp   frame

; The two digits of A at HL.
number:   ld   b, a
          swap a
          and  15
          add  a, '0'
          ld   [hl+], a
          ld   a, b
          and  15
          add  a, '0'
          ld   [hl], a
          ret

bar:      ld   hl, MAP + 8
          ld   a, [score]
          call number
          ld   hl, MAP + 17
          ld   a, [seconds]
          jr   number

; --- The best result, on the cartridge ----------------------------------------------------------

load_best:
          ld   a, 0x0A          ; opens the RAM
          ld   [0x0000], a
          ld   hl, kept
          ld   a, [hl+]
          ld   b, a
          ld   a, [hl]
          cpl
          cp   b                ; a new cartridge holds anything, but not this
          jr   nz, .none
          ld   a, b
          ld   [best], a
.none:    xor  a
          ld   [0x0000], a
          ret
save_best:
          ld   b, a
          ld   a, 0x0A
          ld   [0x0000], a
          ld   hl, kept
          ld   a, b
          ld   [hl+], a
          cpl
          ld   [hl], a
          xor  a
          ld   [0x0000], a      ; closed, nothing can happen to it
          ret

; --- Sound -----------------------------------------------------------------------------------------

start_sound:
          ld   a, 0x80
          ldh  [NR52], a
          ld   a, 0x55
          ldh  [NR50], a
          ld   a, 0b11011110    ; the melody more to the right, the crickets to the left
          ldh  [NR51], a
          xor  a
          ldh  [NR30], a
          ld   hl, wave
          ld   c, 0x30
.wave:    ld   a, [hl+]
          ldh  [c], a
          inc  c
          bit  6, c
          jr   z, .wave
          ld   a, 0x80
          ldh  [NR30], a
          ld   a, 1
          ld   [until_note], a
          ret

sound_catch:
          ld   a, 0x16          ; it goes up quickly
          ldh  [NR10], a
          ld   a, 0x80
          ldh  [NR11], a
          ld   a, 0xA1
          ldh  [NR12], a
          ld   a, low(G5)
          ldh  [NR13], a
          ld   a, 0x80 + high(G5)
          ldh  [NR14], a
          ret
sound_end:
          ld   a, 0x3E          ; and down slowly
          ldh  [NR10], a
          ld   a, 0x80
          ldh  [NR11], a
          ld   a, 0xA5
          ldh  [NR12], a
          ld   a, low(D5)
          ldh  [NR13], a
          ld   a, 0x80 + high(D5)
          ldh  [NR14], a
          ret

music:    ld   a, [count]       ; the crickets: three times shortly, and then a long rest
          and  0b01110011
          jr   nz, .notes
          ld   a, [count]
          and  0b00001100
          cp   0b00001100
          jr   z, .notes
          ld   a, 0x3E
          ldh  [NR41], a
          ld   a, 0x31
          ldh  [NR42], a
          ld   a, 0x11
          ldh  [NR43], a
          ld   a, 0xC0
          ldh  [NR44], a
.notes:   ld   hl, until_note
          dec  [hl]
          ret  nz
          ld   [hl], STEP
          ld   a, [note]
          ld   c, a
          inc  a
          cp   LENGTH
          jr   nz, .keep
          xor  a
.keep:    ld   [note], a
          ld   a, c
          ld   hl, melody
          call pitch
          jr   z, .bass
          ld   a, 0x80
          ldh  [NR21], a
          ld   a, 0x74          ; loud, and slowly softer
          ldh  [NR22], a
          ld   a, e
          ldh  [NR23], a
          ld   a, d
          or   0x80
          ldh  [NR24], a
.bass:    ld   a, c
          and  3
          ret  nz
          ld   a, c
          rrca
          rrca
          ld   hl, bass
          call pitch
          ret  z
          xor  a
          ldh  [NR31], a
          ld   a, 0x40
          ldh  [NR32], a
          ld   a, e
          ldh  [NR33], a
          ld   a, d
          or   0x80
          ldh  [NR34], a
          ret

; Entry A of the notes at HL, in DE. Z if there is none.
pitch:    add  a, a
          ld   e, a
          ld   d, 0
          add  hl, de
          ld   a, [hl+]
          ld   e, a
          ld   d, [hl]
          or   d
          ret

D4 = 1602               ; notes, as the sound channels want them
E4 = 1650
G4 = 1714
A4 = 1750
B4 = 1783
D5 = 1825
E5 = 1849
G5 = 1881
A5 = 1899

melody:   dw   B4, 0, D5, 0, E5, 0, D5, 0,  B4, 0, A4, 0, G4, 0, 0, 0
          dw   A4, 0, B4, 0, D5, 0, B4, 0,  A4, 0, 0, 0, E4, 0, D4, 0
          dw   B4, 0, D5, 0, E5, 0, G5, 0,  A5, 0, G5, 0, E5, 0, 0, 0
          dw   D5, 0, E5, 0, D5, B4, A4, 0, G4, 0, 0, 0, 0, 0, 0, 0

LOW_G = 1379            ; the bass plays them an octave lower
LOW_B = 1517
LOW_C = 1547
LOW_D = 1602
LOW_E = 1650

bass:     dw   LOW_G, LOW_D, LOW_C, LOW_G
          dw   LOW_D, LOW_B, LOW_D, LOW_D
          dw   LOW_G, LOW_E, LOW_C, LOW_E
          dw   LOW_D, LOW_D, LOW_G, LOW_D

wave:     db   0x02, 0x46, 0x8A, 0xBC, 0xDE, 0xEF, 0xFF, 0xFE
          db   0xED, 0xCB, 0xA8, 0x64, 0x32, 0x11, 0x00, 0x01

; --- Before the first picture ------------------------------------------------------------------------

; Switches the picture off. That is only allowed when it is done.
dark_screen:
          ldh  a, [LCDC]
          bit  7, a
          ret  z
.wait:    ldh  a, [LY]
          cp   144
          jr   nz, .wait
          xor  a
          ldh  [LCDC], a
          ret

; DE times A from HL on.
fill:     ld   c, a
.next:    ld   a, c
          ld   [hl+], a
          dec  de
          ld   a, d
          or   e
          jr   nz, .next
          ret

; BC bytes from HL to DE.
copy:     ld   a, [hl+]
          ld   [de], a
          inc  de
          dec  bc
          ld   a, b
          or   c
          jr   nz, copy
          ret

copy_routine:                   ; runs as copy_objects
          ld   a, high(objects)
          ldh  [DMA], a
          ld   a, 40
          dec  a
          jr   nz, here - 1
          ret
copy_end:

load_tiles:
          ld   hl, 0x8000
          ld   de, 0x1800
          xor  a
          call fill
          ld   hl, sprites
          ld   de, 0x8000
          ld   bc, sprites_end - sprites
          call copy
          ld   hl, scenery
          ld   de, 0x8000 + ' ' * 16
          ld   bc, scenery_end - scenery
          call copy
          ld   hl, digits
          ld   de, 0x8000 + '0' * 16
          ld   b, 10 * 8
          call letters
          ld   hl, alphabet
          ld   de, 0x8000 + 'A' * 16
          ld   b, 26 * 8
letters:  ld   a, [hl+]         ; B rows with one bit for each dot, so every dot is 0 or 3
          ld   [de], a
          inc  de
          ld   [de], a
          inc  de
          dec  b
          jr   nz, letters
          ret

; The meadow on both maps, and the bar.
load_scene:
          ld   hl, MAP + SCENE * 32
          call .meadow
          ld   hl, MAP_TEXT + SCENE * 32
          call .meadow
          ld   hl, MAP
          ld   de, 64
          ld   a, ' '
          call fill
          ld   hl, bar_words
          call say
          ld   a, [is_color]
          or   a
          ret  z
          ld   a, 1
          ldh  [VBK], a
          ld   hl, MAP
          ld   de, 64
          ld   a, 4
          call fill
          xor  a
          ldh  [VBK], a
          ret
.meadow:  ld   de, scene
          ld   b, HEIGHT
.next:    push bc
          ld   c, WIDTH
          call line
          ld   bc, 32 - WIDTH
          add  hl, bc
          pop  bc
          dec  b
          jr   nz, .next
          ret

colours:  ld   hl, map_colours
          ld   c, low(BCPS)
          ld   b, 5 * 8
          call .load
          ld   c, low(OCPS)
          ld   b, 4 * 8
.load:    ld   a, 0x80          ; from the first one on
          ldh  [c], a
          inc  c
.next:    ld   a, [hl+]
          ldh  [c], a
          dec  b
          jr   nz, .next
          ret

; --- Colours, words and pictures -----------------------------------------------------------------------

RED = 1                 ; each from 0 to 31
GREEN = 32
BLUE = 1024
NIGHT = 2*RED + 3*GREEN + 9*BLUE

map_colours:
          dw   NIGHT, 5*RED + 7*GREEN + 15*BLUE, 14*RED + 17*GREEN + 25*BLUE, 31*RED + 30*GREEN + 22*BLUE   ; sky
          dw   NIGHT, 3*RED + 8*GREEN + 12*BLUE, 5*RED + 12*GREEN + 14*BLUE, 9*RED + 17*GREEN + 17*BLUE     ; hills
          dw   3*RED + 8*GREEN + 12*BLUE, 3*RED + 13*GREEN + 7*BLUE, 8*RED + 20*GREEN + 8*BLUE, 28*RED + 18*GREEN + 24*BLUE ; grass
          dw   NIGHT, 0, 0, 31*RED + 28*GREEN + 17*BLUE                                                     ; words
          dw   0, 0, 0, 24*RED + 28*GREEN + 31*BLUE                                                         ; the bar
; and for the objects, where the first one is never seen
          dw   0, 9*RED + 14*GREEN + 20*BLUE, 18*RED + 24*GREEN + 28*BLUE, 31*RED + 31*GREEN + 31*BLUE      ; the jar
          dw   0, 9*RED + 15*GREEN + 4*BLUE, 21*RED + 28*GREEN + 6*BLUE, 31*RED + 31*GREEN + 20*BLUE        ; glowing
          dw   0, 8*RED + 9*GREEN + 13*BLUE, 10*RED + 11*GREEN + 15*BLUE, 13*RED + 15*GREEN + 19*BLUE       ; dark
          dw   0, 18*RED + 9*GREEN + 1*BLUE, 31*RED + 20*GREEN + 2*BLUE, 31*RED + 30*GREEN + 14*BLUE        ; golden

title_words:
          db   14
          dw   MAP_TEXT + (SCENE + 4) * 32 + 3
          db   "FIREFLY MEADOW"
          db   11
          dw   MAP_TEXT + (SCENE + 8) * 32 + 4
          db   "PRESS START"
          db   0
over_words:
          db   10
          dw   MAP_TEXT + (SCENE + 4) * 32 + 5
          db   "TIME IS UP"
          db   9
          dw   MAP_TEXT + (SCENE + 6) * 32 + 5
          db   "CAUGHT 00"
          db   7
          dw   MAP_TEXT + (SCENE + 8) * 32 + 7
          db   "BEST 00"
          db   0
better_words:
          db   3
          dw   MAP_TEXT + (SCENE + 8) * 32 + 3
          db   "NEW"
bar_words:
          db   18
          dw   MAP + 1
          db   "CAUGHT 00  TIME 60"

; The meadow. Every character here is a tile of the same number.
scene:    db   "    .          .    "
          db   " *       .         ."
          db   "      .        !$   "
          db   "  .        *   ()   "
          db   "         .          "
          db   "   *             .  "
          db   ".       .    .      "
          db   "     .          *   "
          db   "  .        .        "
          db   "       /-%          "
          db   "  /-% /###%    /--% "
          db   "%/###%#####%  /####%"
          db   "############%/######"
          db   ",,,,,,,,,,,,,,,,,,,,"
          db   "+++&++++++++++++&+++"
          db   "++++++++&+++++++++++"
          db   "++++++++++++++++++++"
          db   "++++++++++++++++++++"

; The palettes of these tiles, from the space on.
palettes: db   0, 0, 0, 1, 0, 1, 2, 0, 0, 0, 0, 2, 2, 1, 0, 1

scenery:  pic  ........         ; the sky
          pic  ........
          pic  ........
          pic  ........
          pic  ........
          pic  ........
          pic  ........
          pic  ........
          pic  ........         ; ! the moon
          pic  ........
          pic  .....333
          pic  ...33333
          pic  ..333333
          pic  ..333323
          pic  .3333333
          pic  .3333333
          ds   16               ; " cannot be written in a text
          pic  11111111         ; # a hill
          pic  11111111
          pic  11111111
          pic  11111111
          pic  11111111
          pic  11111111
          pic  11111111
          pic  11111111
          pic  ........         ; $ the moon
          pic  ........
          pic  222.....
          pic  3222....
          pic  332222..
          pic  333222..
          pic  3332222.
          pic  3322222.
          pic  2.......         ; % a hill, going down
          pic  12......
          pic  112.....
          pic  1112....
          pic  11112...
          pic  111112..
          pic  1111112.
          pic  11111112
          pic  11111111         ; & a flower in the grass
          pic  11131111
          pic  11333111
          pic  11131111
          pic  11121111
          pic  21121112
          pic  12121121
          pic  11111111
          ds   16               ; ' is not used
          pic  .3323333         ; ( the moon
          pic  .3333332
          pic  ..333333
          pic  ..333333
          pic  ...33333
          pic  .....333
          pic  ........
          pic  ........
          pic  3332222.         ; ) the moon
          pic  3332222.
          pic  333222..
          pic  332222..
          pic  3222....
          pic  222.....
          pic  ........
          pic  ........
          pic  ........         ; * a star
          pic  ...3....
          pic  ...3....
          pic  .33333..
          pic  ...3....
          pic  ...3....
          pic  ........
          pic  ........
          pic  11111111         ; + grass
          pic  11112111
          pic  12112112
          pic  12111112
          pic  11111111
          pic  11211111
          pic  11211211
          pic  11111211
          pic  ......1.         ; , the edge of the grass
          pic  .1....1.
          pic  .1.1.11.
          pic  .111.111
          pic  11111111
          pic  12111111
          pic  12112111
          pic  11112111
          pic  ........         ; - the top of a hill
          pic  ........
          pic  22222222
          pic  11111111
          pic  11111111
          pic  11111111
          pic  11111111
          pic  11111111
          pic  ........         ; . a small star
          pic  ........
          pic  ........
          pic  ....2...
          pic  ........
          pic  ........
          pic  ........
          pic  ........
          pic  .......2         ; / a hill, going up
          pic  ......21
          pic  .....211
          pic  ....2111
          pic  ...21111
          pic  ..211111
          pic  .2111111
          pic  21111111
scenery_end:

sprites:  pic  ...22222         ; the left half of the jar, two tiles high
          pic  ...21111
          pic  ...22222
          pic  ....2...
          pic  ...2....
          pic  ..2.....
          pic  .2..3...
          pic  .2.3....
          pic  .2.3....
          pic  .2......
          pic  .2......
          pic  .2......
          pic  .2......
          pic  .2......
          pic  .2111111
          pic  ..222222
          pic  .2....2.         ; glowing, wings up
          pic  ..2..2..
          pic  ...22...
          pic  ..1331..
          pic  .133331.
          pic  .133331.
          pic  ..1331..
          pic  ........
          ds   16
          pic  ........         ; glowing, wings down
          pic  ........
          pic  .222222.
          pic  2.1331.2
          pic  .133331.
          pic  .133331.
          pic  ..1331..
          pic  ........
          ds   16
          pic  ........         ; dark, wings up
          pic  ..3..3..
          pic  ..3113..
          pic  ...22...
          pic  ...22...
          pic  ...11...
          pic  ........
          pic  ........
          ds   16
          pic  ........         ; dark, wings down
          pic  ........
          pic  ...11...
          pic  .332233.
          pic  ...22...
          pic  ...11...
          pic  ........
          pic  ........
          ds   16
          pic  ........         ; sparks
          pic  .3....3.
          pic  ..2..2..
          pic  ........
          pic  ........
          pic  ..2..2..
          pic  .3....3.
          pic  ........
          ds   16
          pic  3..2...3         ; and more of them
          pic  ........
          pic  ........
          pic  2......2
          pic  ........
          pic  ........
          pic  ........
          pic  3...2..3
          ds   16
sprites_end:

digits:
          db   0, 0x38, 0x44, 0x4C, 0x54, 0x64, 0x44, 0x38 ; 0
          db   0, 0x10, 0x30, 0x10, 0x10, 0x10, 0x10, 0x38 ; 1
          db   0, 0x38, 0x44, 0x04, 0x18, 0x20, 0x40, 0x7C ; 2
          db   0, 0x78, 0x04, 0x04, 0x38, 0x04, 0x04, 0x78 ; 3
          db   0, 0x08, 0x18, 0x28, 0x48, 0x7C, 0x08, 0x08 ; 4
          db   0, 0x7C, 0x40, 0x78, 0x04, 0x04, 0x44, 0x38 ; 5
          db   0, 0x38, 0x40, 0x40, 0x78, 0x44, 0x44, 0x38 ; 6
          db   0, 0x7C, 0x04, 0x08, 0x10, 0x20, 0x20, 0x20 ; 7
          db   0, 0x38, 0x44, 0x44, 0x38, 0x44, 0x44, 0x38 ; 8
          db   0, 0x38, 0x44, 0x44, 0x3C, 0x04, 0x04, 0x38 ; 9
alphabet:
          db   0, 0x38, 0x44, 0x44, 0x7C, 0x44, 0x44, 0x44 ; A
          db   0, 0x78, 0x44, 0x44, 0x78, 0x44, 0x44, 0x78 ; B
          db   0, 0x3C, 0x40, 0x40, 0x40, 0x40, 0x40, 0x3C ; C
          db   0, 0x78, 0x44, 0x44, 0x44, 0x44, 0x44, 0x78 ; D
          db   0, 0x7C, 0x40, 0x40, 0x78, 0x40, 0x40, 0x7C ; E
          db   0, 0x7C, 0x40, 0x40, 0x78, 0x40, 0x40, 0x40 ; F
          db   0, 0x3C, 0x40, 0x40, 0x4C, 0x44, 0x44, 0x3C ; G
          db   0, 0x44, 0x44, 0x44, 0x7C, 0x44, 0x44, 0x44 ; H
          db   0, 0x38, 0x10, 0x10, 0x10, 0x10, 0x10, 0x38 ; I
          db   0, 0x1C, 0x08, 0x08, 0x08, 0x08, 0x48, 0x30 ; J
          db   0, 0x44, 0x48, 0x50, 0x60, 0x50, 0x48, 0x44 ; K
          db   0, 0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 0x7C ; L
          db   0, 0x44, 0x6C, 0x54, 0x54, 0x44, 0x44, 0x44 ; M
          db   0, 0x44, 0x64, 0x54, 0x54, 0x4C, 0x44, 0x44 ; N
          db   0, 0x38, 0x44, 0x44, 0x44, 0x44, 0x44, 0x38 ; O
          db   0, 0x78, 0x44, 0x44, 0x78, 0x40, 0x40, 0x40 ; P
          db   0, 0x38, 0x44, 0x44, 0x44, 0x54, 0x48, 0x34 ; Q
          db   0, 0x78, 0x44, 0x44, 0x78, 0x50, 0x48, 0x44 ; R
          db   0, 0x3C, 0x40, 0x40, 0x38, 0x04, 0x04, 0x78 ; S
          db   0, 0x7C, 0x10, 0x10, 0x10, 0x10, 0x10, 0x10 ; T
          db   0, 0x44, 0x44, 0x44, 0x44, 0x44, 0x44, 0x38 ; U
          db   0, 0x44, 0x44, 0x44, 0x44, 0x44, 0x28, 0x10 ; V
          db   0, 0x44, 0x44, 0x44, 0x54, 0x54, 0x6C, 0x44 ; W
          db   0, 0x44, 0x44, 0x28, 0x10, 0x28, 0x44, 0x44 ; X
          db   0, 0x44, 0x44, 0x28, 0x10, 0x10, 0x10, 0x10 ; Y
          db   0, 0x7C, 0x04, 0x08, 0x10, 0x20, 0x40, 0x7C ; Z

; --- What the game remembers -------------------------------------------------------------------------------

          org  0xA000           ; on the cartridge
kept:     ds   2                ; the best result, and the same with all bits turned over

          org  0xC000
objects:  ds   160              ; a copy, because the picture reads the real ones all the time
flies:    ds   FLIES * FLY
jar_x:    ds   1
jar_y:    ds   1
score:    ds   1                ; these four are written so that their digits can be shown
seconds:  ds   1
best:     ds   1
frames:   ds   1                ; until the next second
count:    ds   1                ; goes up by one in every frame
held:     ds   1
pressed:  ds   1
seed:     ds   2
is_color: ds   1
note:     ds   1                ; the next one
until_note: ds 1                ; frames
row:      ds   WIDTH            ; the palettes of a row of tiles

          org  0xFF80
copy_objects: ds 10
is_new:   ds   1                ; set when a new frame begins
`;
