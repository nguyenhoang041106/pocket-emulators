export const METEORS = String.raw`; METEORS
; Fly between the meteors and pick up the crystals, which are worth five points.
; The best result is kept, even after the page has been closed.
;
; The meteors are never moved one by one. The whole picture scrolls down, and
; each new line at the top gets the next row of dots of the meteors that come in.

machine superchip
speed 90

ship    = V3
row     = V4       ; the row of the new meteors that comes next
left_x  = V5       ; where they are
right_x = V6
left_p  = V7       ; which pictures they have
right_p = V8
lives   = V9
score   = VA
rate    = VB       ; how much faster than one line in each move
part    = VC       ; the part of a line that is left over
gem     = VD       ; lines since the crystal came in, or 0

LEFT = 7
RIGHT = 9
SHIP_Y = 46
GAP = 24           ; lines from one pair of meteors to the next
CRYSTAL = 96       ; the place of its picture among the others

begin:    HIGH
          LD   score, 0
          LD   rate, 0
          LD   lives, 3
          LD   ship, 56

ready:    CLS                    ; one ship for each life that is left
          LD   I, picture
          LD   V0, 34
          LD   V1, 24
          LD   V2, lives
.draw:    DRW  V0, V1, 0
          ADD  V0, 22
          ADD  V2, -1
          SE   V2, 0
          JP   .draw
          LD   V0, 70
          CALL wait
          CLS
          LD   row, GAP - 1
          LD   gem, 0
          LD   part, 0
          LD   I, picture
          LD   V1, SHIP_Y
          DRW  ship, V1, 0

move:     LD   V0, 2
          LD   DT, V0
          LD   I, picture
          LD   V1, SHIP_Y
          DRW  ship, V1, 0       ; the ship does not scroll with the rest

          LD   V0, LEFT
          SKP  V0
          JP   .right
          SE   ship, 0
          ADD  ship, -2
.right:   LD   V0, RIGHT
          SKP  V0
          JP   .scroll
          SE   ship, 112
          ADD  ship, 2

.scroll:  CALL line
          ADD  part, rate        ; now and then a second line
          SE   VF, 0
          CALL line
          CALL catch

          LD   I, picture
          LD   V1, SHIP_Y
          DRW  ship, V1, 0
          SE   VF, 0
          JP   hit
.wait:    LD   V0, DT
          SE   V0, 0
          JP   .wait
          JP   move

; Scrolls by one line and draws the next row of the new meteors.
line:     SCD  1
          SE   gem, 0
          ADD  gem, 1
          ADD  row, 1
          SNE  row, GAP
          CALL choose
          LD   V0, 15
          SUB  V0, row           ; the lowest row comes first
          SNE  VF, 0
          RET
          ADD  V0, V0
          LD   V1, 0
          LD   I, pictures
          ADD  I, left_p
          ADD  I, V0
          LD   V2, left_x
          CALL pair
          LD   I, pictures
          ADD  I, right_p
          ADD  I, V0
          LD   V2, right_x
pair:     DRW  V2, V1, 1         ; sixteen dots
          ADD  V2, 8
          LD   VE, 1
          ADD  I, VE
          DRW  V2, V1, 1
          RET

; Two new meteors, one in each half. Sometimes the right one is a crystal.
choose:   LD   row, 0
          SE   score, 255
          ADD  score, 1
          SE   rate, 254         ; a little faster each time
          ADD  rate, 2
          RND  left_x, 63
          LD   V0, 48
          SUB  V0, left_x
          SNE  VF, 0
          ADD  left_x, -16
          RND  right_x, 63
          LD   V0, 48
          SUB  V0, right_x
          SNE  VF, 0
          ADD  right_x, -16
          ADD  right_x, 64
          RND  left_p, 0x60      ; 0, 32 or 64
          SNE  left_p, CRYSTAL
          LD   left_p, 0
          RND  right_p, 0x60
          SE   right_p, CRYSTAL
          RET
          SE   gem, 0            ; one crystal at a time
          LD   right_p, 32
          SNE  gem, 0
          LD   gem, 1
          RET

; Is the ship at the crystal? Its picture has rows 3 to 12, and columns 3 to 12 too.
catch:    LD   V0, gem
          ADD  V0, -(SHIP_Y - 9 + 16)
          LD   V1, 24            ; as many lines as the two can touch
          SUB  V1, V0
          SNE  VF, 0
          JP   .gone
          LD   V0, ship
          ADD  V0, 12
          SUB  V0, right_x       ; from 0 to 24 when they are close enough
          SNE  VF, 0
          RET
          LD   V1, 24
          SUB  V1, V0
          SNE  VF, 0
          RET
          LD   V1, gem           ; take it away
          ADD  V1, -16
          LD   I, crystal
          DRW  right_x, V1, 0
          LD   gem, 0
          LD   V0, 5             ; only adding a register sets VF
          ADD  score, V0
          SE   VF, 0
          LD   score, 255
          LD   V0, 6
          LD   ST, V0
          RET
.gone:    LD   V0, 80            ; below the picture?
          SUB  V0, gem
          SNE  VF, 0
          LD   gem, 0
          RET

hit:      LD   V0, 25
          LD   ST, V0
          LD   I, picture
          LD   V1, SHIP_Y
          LD   VE, 9
.blink:   DRW  ship, V1, 0
          LD   V0, 5
          CALL wait
          ADD  VE, -1
          SE   VE, 0
          JP   .blink
          ADD  lives, -1
          SE   lives, 0
          JP   ready

          LD   V0, R             ; the best result so far
          LD   V1, V0
          SUB  V1, score
          SE   VF, 0
          JP   .keep
          LD   V0, score
          LD   R, V0
.keep:    CLS
          LD   VE, V0
          LD   V1, 10
          LD   V0, score
          CALL big
          LD   V0, VE
          LD   V1, 38
          CALL big
          LD   I, crown
          LD   V0, 26
          LD   V1, 40
          DRW  V0, V1, 6
          LD   V0, 40
          CALL wait
          LD   V0, K
          JP   begin

; Writes V0 in large digits in the middle at height V1.
big:      LD   I, digits
          LD   B, V0
          LD   V6, V1
          LD   V2, [I]
          LD   V5, 43
          LD   HF, V0
          DRW  V5, V6, 10
          ADD  V5, 14
          LD   HF, V1
          DRW  V5, V6, 10
          ADD  V5, 14
          LD   HF, V2
          DRW  V5, V6, 10
          RET

wait:     LD   DT, V0
.wait:    LD   V0, DT
          SE   V0, 0
          JP   .wait
          RET

picture:  DB   %.......#........
          DB   %.......#........
          DB   %......###.......
          DB   %......#.#.......
          DB   %......#.#.......
          DB   %.....##.##......
          DB   %.....##.##......
          DB   %....#######.....
          DB   %....#######.....
          DB   %...###.#.###....
          DB   %..####.#.####...
          DB   %.#####.#.#####..
          DB   %.##..#####..##..
          DB   %.#...#####...#..
          DB   %......#.#.......
          DB   %................

pictures: DB   %.....#####......
          DB   %...##.....##....
          DB   %..#..##.....#...
          DB   %.#..#..#.....#..
          DB   %.#..#..#......#.
          DB   %#....##.......#.
          DB   %#..........##..#
          DB   %#.........#..#.#
          DB   %#...#......##..#
          DB   %.#...#.........#
          DB   %.#............#.
          DB   %..#....##.....#.
          DB   %...#..#..#...#..
          DB   %....#..##...#...
          DB   %.....##...##....
          DB   %.......###......

          DB   %................
          DB   %................
          DB   %......####......
          DB   %....##....#.....
          DB   %...#...#...##...
          DB   %...#..#......#..
          DB   %..#...........#.
          DB   %..#.....##....#.
          DB   %..#....#..#...#.
          DB   %...#....##...#..
          DB   %...#.........#..
          DB   %....#..#....#...
          DB   %.....##...##....
          DB   %.......###......
          DB   %................
          DB   %................

          DB   %................
          DB   %...####.........
          DB   %..#....##.......
          DB   %.#..#....##.....
          DB   %.#.#.......#....
          DB   %.#..........#...
          DB   %..#....#.....#..
          DB   %..#...#......#..
          DB   %...#....##...#..
          DB   %....#..#..#..#..
          DB   %.....#..##..#...
          DB   %......#....#....
          DB   %.......####.....
          DB   %................
          DB   %................
          DB   %................

crystal:  DB   %................
          DB   %................
          DB   %................
          DB   %.......##.......
          DB   %......####......
          DB   %.....##.###.....
          DB   %....##.#####....
          DB   %...##.#######...
          DB   %...##.#######...
          DB   %....##.#####....
          DB   %.....##.###.....
          DB   %......####......
          DB   %.......##.......
          DB   %................
          DB   %................
          DB   %................
crown:    DB   %#..#..#.
          DB   %##.#.##.
          DB   %#######.
          DB   %#######.
          DB   %........
          DB   %#######.
digits:   DS   3
`;
