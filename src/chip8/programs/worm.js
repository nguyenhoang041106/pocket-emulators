export const WORM = String.raw`; WORM
; Steer the worm to the food. Every bite makes it longer.
; It must not touch the wall or itself.
;
; The picture itself is used to notice this: drawing the head sets VF when
; there was something in its place already.

machine chip8

head_x = V3
head_y = V4
way    = V5       ; 0 up, 1 right, 2 down, 3 left
wish   = V6       ; the way the player asked for
food_x = V7
food_y = V8
score  = V9
grow   = VA       ; how many parts are still to come
first  = VB       ; the place of the head in the list of parts
last   = VC       ; the place of the tail
speed  = VD       ; frames between two moves

UP = 5
DOWN = 8
LEFT = 7
RIGHT = 9

start:    CLS
          CALL wall
          LD   head_x, 21
          LD   head_y, 15
          LD   way, 1
          LD   wish, 1
          LD   score, 0
          LD   grow, 4
          LD   first, 0
          LD   last, 0
          LD   speed, 7
          LD   I, dot
          DRW  head_x, head_y, 2
          CALL remember
          CALL feed

move:     LD   DT, speed
.wait:    CALL ask
          LD   V0, DT
          SE   V0, 0
          JP   .wait

          LD   V0, wish        ; turning straight back is not possible
          LD   V1, 2
          XOR  V0, V1
          SE   V0, way
          LD   way, wish

          SNE  way, 0
          ADD  head_y, -2
          SNE  way, 1
          ADD  head_x, 2
          SNE  way, 2
          ADD  head_y, 2
          SNE  way, 3
          ADD  head_x, -2

          SE   grow, 0         ; the tail moves on, unless the worm grows
          JP   .longer
          CALL forget
          JP   .head
.longer:  ADD  grow, -1

.head:    SE   head_x, food_x
          JP   .free
          SE   head_y, food_y
          JP   .free
          CALL eat
          JP   move
.free:    LD   I, dot
          DRW  head_x, head_y, 2
          SE   VF, 0
          JP   over
          CALL remember
          JP   move

; The head takes the place of the food, so nothing has to be drawn for it.
eat:      CALL remember
          ADD  score, 1
          SE   score, 61       ; the list has room for 256 parts
          JP   .fine
          LD   score, 60
          JP   .beep
.fine:    ADD  grow, 4
.beep:    LD   V0, 4
          LD   ST, V0
          LD   V0, 7           ; faster after every eighth bite
          AND  V0, score
          SE   V0, 0
          JP   feed
          SE   speed, 3
          ADD  speed, -1

; Puts food somewhere free. If the place is taken, VF tells so.
feed:     RND  food_x, 31
          SNE  food_x, 31
          JP   feed
          RND  food_y, 15
          SNE  food_y, 15
          JP   feed
          ADD  food_x, food_x
          ADD  food_x, 1
          ADD  food_y, food_y
          ADD  food_y, 1
          LD   I, dot
          DRW  food_x, food_y, 2
          SNE  VF, 0
          RET
          DRW  food_x, food_y, 2
          JP   feed

; Writes the place of the head into the list.
remember: ADD  first, 1
          LD   I, parts
          ADD  I, first
          ADD  I, first
          LD   V0, head_x
          LD   V1, head_y
          LD   [I], V1
          RET

; Takes the last part away.
forget:   ADD  last, 1
          LD   I, parts
          ADD  I, last
          ADD  I, last
          LD   V1, [I]
          LD   I, dot
          DRW  V0, V1, 2
          RET

ask:      LD   V0, UP
          SKNP V0
          LD   wish, 0
          LD   V0, RIGHT
          SKNP V0
          LD   wish, 1
          LD   V0, DOWN
          SKNP V0
          LD   wish, 2
          LD   V0, LEFT
          SKNP V0
          LD   wish, 3
          RET

wall:     LD   V0, 0
          LD   V1, 0
          LD   V2, 31
          LD   I, across
.across:  DRW  V0, V1, 1
          DRW  V0, V2, 1
          ADD  V0, 8
          SE   V0, 64
          JP   .across
          LD   V0, 0
          LD   V1, 1
          LD   V2, 63
          LD   I, dot
.down:    LD   I, upright
          DRW  V0, V1, 10
          DRW  V2, V1, 10
          ADD  V1, 10
          SE   V1, 31
          JP   .down
          RET

over:     LD   V0, 25
          LD   ST, V0
          LD   DT, V0
.wait:    LD   V0, DT
          SE   V0, 0
          JP   .wait
          CLS
          LD   I, digits
          LD   B, score
          LD   V2, [I]
          LD   V3, 27
          LD   V4, 13
          LD   F, V1
          DRW  V3, V4, 5
          ADD  V3, 5
          LD   F, V2
          DRW  V3, V4, 5
          LD   V0, K
          JP   start

across:   DB   %########
upright:  DB   %#......., %#......., %#......., %#......., %#.......
          DB   %#......., %#......., %#......., %#......., %#.......
dot:      DB   %##......
          DB   %##......
digits:   DS   3
          ALIGN 2
parts:    DS   512
`;
