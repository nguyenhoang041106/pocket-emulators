export const LANTERNS = String.raw`; LANTERNS
; A quiet evening at a lake. Space lets another lantern go.
;
; The picture has two planes. The hills and the water are in the first one, the
; light of the lanterns is in the second, and their flames are in both. That
; makes four colours.

machine xochip
speed 400

x     = V1
y     = V2
slot  = V5       ; the lantern that is looked at
beat  = V6       ; counts the moves
note  = V7       ; the place in the tune
age   = V8       ; how long the note has been sounding
pause = V9       ; moves until the next lantern goes by itself
held  = VA       ; whether the key was held before

SLOTS = 7
SHORE = 34       ; the height at which a lantern sets out

          HIGH
          CALL scene
          LD   beat, 0
          LD   note, 0
          LD   age, 0
          LD   pause, 10
          LD   held, 0

move:     LD   V0, 4
          LD   DT, V0
          CALL sing
          CALL release
          LD   slot, 0
.next:    CALL float
          ADD  slot, 1
          SE   slot, SLOTS
          JP   .next
          ADD  beat, 1
.wait:    LD   V0, DT
          SE   V0, 0
          JP   .wait
          JP   move

; Lets a lantern go when it is time, or when the key is pressed.
release:  LD   V0, 6
          LD   V3, 0
          SKNP V0
          LD   V3, 1
          LD   V4, held
          LD   held, V3
          SNE  V3, 1
          SE   V4, 0
          JP   .alone
          JP   .go
.alone:   ADD  pause, -1
          SE   pause, 0
          RET
.go:      RND  pause, 15
          ADD  pause, 14
          LD   slot, 0           ; look for one that is not in use
.look:    CALL read
          SNE  y, 0
          JP   .free
          ADD  slot, 1
          SE   slot, SLOTS
          JP   .look
          RET
.free:    RND  x, 63
          RND  V0, 47
          ADD  x, V0
          LD   y, SHORE
          CALL write
          JP   draw

; Moves one lantern up by a dot, and now and then to a side.
float:    CALL read
          SNE  y, 0
          RET
          LD   V0, 1             ; the lanterns take turns
          AND  V0, slot
          LD   V3, 1
          AND  V3, beat
          SE   V0, V3
          RET
          CALL draw              ; drawing it again takes it away
          ADD  y, -1
          RND  V0, 31
          SNE  V0, 0
          ADD  x, 1
          SNE  V0, 1
          ADD  x, -1
          LD   V0, 127
          AND  x, V0
          CALL write
          SNE  y, 0
          RET

draw:     PLANE 3
          LD   I, lantern
          DRW  x, y, 0
          PLANE 2                ; its light on the water
          LD   I, light
          LD   V0, y
          SHR  V0, V0
          LD   V3, 62
          SUB  V3, V0
          LD   V4, x
          ADD  V4, 4
          DRW  V4, V3, 2
          RET

; The place of lantern number slot, in x and y. Not in use if y is 0.
read:     LD   I, places
          ADD  I, slot
          ADD  I, slot
          LOAD x - y
          RET
write:    LD   I, places
          ADD  I, slot
          ADD  I, slot
          SAVE x - y
          RET

; One step of the tune. A note loses its brightness while it sounds.
sing:     LD   V0, 1
          AND  V0, beat
          SE   V0, 0
          JP   .hold
          LD   I, tune
          ADD  I, note
          LD   V0, [I]
          ADD  note, 1
          SNE  note, 64
          LD   note, 0
          SNE  V0, 0             ; 0 lets the last one go on
          JP   .hold
          PITCH V0
          LD   age, 0
.hold:    SNE  age, 7
          RET
          LD   V0, age
          SHR  V0, V0
          SHL  V0, V0
          SHL  V0, V0
          SHL  V0, V0
          SHL  V0, V0
          LD   I, sounds
          ADD  I, V0
          AUDIO
          LD   V0, 5
          LD   ST, V0
          ADD  age, 1
          RET

scene:    PLANE 1
          LD   V3, 40            ; stars
.star:    RND  x, 127
          RND  y, 31
          LD   I, star
          DRW  x, y, 1
          ADD  V3, -1
          SE   V3, 0
          JP   .star
          LD   x, 0
          LD   y, 32
          LD   I, hills
          LD   V3, 32
.hill:    DRW  x, y, 0
          ADD  I, V3
          ADD  x, 16
          SE   x, 128
          JP   .hill
          LD   y, 50             ; waves
.row:     LD   V3, 9
.wave:    RND  x, 127
          LD   I, wave
          DRW  x, y, 1
          ADD  V3, -1
          SE   V3, 0
          JP   .wave
          ADD  y, 3
          SE   y, 65
          JP   .row
          RET

; Semitones are four apart. 64 is a B, and 0 holds the note before.
tune:     DB   112, 0, 92, 0, 104, 92, 84, 0,   76, 0, 84, 92, 84, 0, 64, 0
          DB   92, 0, 104, 0, 112, 104, 92, 0,  84, 0, 76, 84, 64, 0, 0, 0
          DB   124, 0, 112, 0, 104, 112, 92, 0, 104, 0, 92, 84, 92, 0, 0, 0
          DB   76, 84, 92, 0, 84, 0, 76, 0,     64, 0, 56, 0, 64, 0, 0, 0

; The same tone four times, each softer than the one before.
sounds:   DW   0x07e0, 0x07e0, 0x07e0, 0x07e0, 0x07e0, 0x07e0, 0x07e0, 0x07e0
          DW   0x03c0, 0x03c0, 0x03c0, 0x03c0, 0x03c0, 0x03c0, 0x03c0, 0x03c0
          DW   0x0180, 0x0180, 0x0180, 0x0180, 0x0180, 0x0180, 0x0180, 0x0180
          DW   0x0100, 0x0100, 0x0100, 0x0100, 0x0100, 0x0100, 0x0100, 0x0100

lantern:  PIC  .....222222.....
          PIC  ....22222222....
          PIC  ...2222222222...
          PIC  ...2222332222...
          PIC  ...2223333222...
          PIC  ...2223333222...
          PIC  ...2233333322...
          PIC  ...2233333322...
          PIC  ...2233333322...
          PIC  ....22333322....
          PIC  ....22333322....
          PIC  .....222222.....
          PIC  ......2222......
          PIC  ................
          PIC  .......22.......
          PIC  ................

star:     DB   %#.......
wave:     DB   %#####...
light:    DB   %.######.
          DB   %..####..

hills:    DB   %................, %................, %................, %................
          DB   %................, %................, %............####, %..........######
          DB   %.......#########, %....############, %..##############, %################
          DB   %################, %################, %################, %################

          DB   %................, %................, %......###......., %....#######.....
          DB   %..###########..., %##############.., %###############., %################
          DB   %################, %################, %################, %################
          DB   %################, %################, %################, %################

          DB   %................, %................, %................, %................
          DB   %................, %................, %................, %................
          DB   %##.............., %#####..........., %########........, %###########.....
          DB   %##############.., %################, %################, %################

          DB   %................, %................, %................, %................
          DB   %................, %................, %................, %................
          DB   %................, %................, %................, %................
          DB   %................, %#######........., %##############.., %################

          DB   %................, %................, %................, %................
          DB   %................, %................, %................, %................
          DB   %................, %................, %.............###, %..........######
          DB   %.......#########, %...#############, %################, %################

          DB   %................, %................, %................, %................
          DB   %................, %...........#####, %.......#########, %....############
          DB   %.###############, %################, %################, %################
          DB   %################, %################, %################, %################

          DB   %.....#####......, %...#########...., %.############..., %##############..
          DB   %###############., %################, %################, %################
          DB   %################, %################, %################, %################
          DB   %################, %################, %################, %################

          DB   %................, %................, %................, %................
          DB   %................, %#..............., %####............, %#######.........
          DB   %##########......, %#############..., %###############., %################
          DB   %################, %################, %################, %################

places:   DS   SLOTS * 2
`;
