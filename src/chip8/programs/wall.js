export const WALL = String.raw`; WALL
; Keep the ball in the air and take the wall apart, brick by brick.
;
; On the original computer every sprite waits for the next frame. So the ball
; and the bat are not taken away and drawn again. One picture with only the dots
; that change does both at once.

machine chip8

bat    = V3
ball_x = V4
ball_y = V5
go_x   = V6       ; 1 to the right, 255 to the left
go_y   = V7       ; 1 down, 255 up
bricks = V8       ; how many are left
lives  = V9
score  = VA
pace   = VB       ; frames between two moves

LEFT = 7
RIGHT = 9
TOP = 7           ; the first row the ball can reach
FLOOR = 31

start:    CLS
          LD   lives, 3
          LD   score, 0
          LD   pace, 4
          CALL show_score
          CALL show_lives
          LD   bat, 28
          LD   I, bat_all
          LD   V1, FLOOR
          DRW  bat, V1, 1
          CALL build

serve:    LD   ball_x, bat       ; the ball starts on the bat
          ADD  ball_x, 3
          LD   ball_y, FLOOR - 1
          LD   go_x, 1
          LD   go_y, 255
          LD   I, dot
          DRW  ball_x, ball_y, 1
          LD   V2, 40            ; a moment to get ready, in which the bat can move
.ready:   LD   DT, pace
          CALL steer
          CALL pause
          ADD  V2, -1
          SE   V2, 0
          JP   .ready

play:     LD   DT, pace
          CALL steer
          CALL fly
          SNE  ball_y, FLOOR
          JP   lost
          SNE  bricks, 0
          JP   cleared
          CALL pause
          JP   play

lost:     LD   I, dot
          DRW  ball_x, ball_y, 1
          LD   V0, 20
          LD   ST, V0
          CALL show_lives
          ADD  lives, -1
          CALL show_lives
          SE   lives, 0
          JP   serve
over:     LD   V0, K
          JP   start

cleared:  LD   I, dot
          DRW  ball_x, ball_y, 1
          SE   pace, 2
          ADD  pace, -1
          CALL build
          JP   serve

pause:    LD   V0, DT
          SE   V0, 0
          JP   pause
          RET

; Moves the bat by two dots.
steer:    LD   V1, FLOOR
          LD   V0, LEFT
          SKP  V0
          JP   .right
          SNE  bat, 0
          RET
          ADD  bat, -2
          LD   I, bat_move
          DRW  bat, V1, 1
          RET
.right:   LD   V0, RIGHT
          SKP  V0
          RET
          SNE  bat, 58
          RET
          LD   I, bat_move
          DRW  bat, V1, 1
          ADD  bat, 2
          RET

; Moves the ball by one dot in both directions, or turns it round.
fly:      LD   V0, ball_x         ; at the sides?
          ADD  V0, go_x
          LD   V1, 64
          AND  V1, V0             ; 64 is just outside, and so is 255
          SNE  V1, 0
          JP   .inside
          LD   V1, 0
          SUB  V1, go_x
          LD   go_x, V1
          LD   V0, ball_x
          ADD  V0, go_x
.inside:  LD   V1, ball_y         ; at the top?
          ADD  V1, go_y
          SE   V1, TOP - 1
          JP   .below
          LD   go_y, 1
          LD   V1, ball_y
          ADD  V1, 1
.below:   SE   V1, FLOOR          ; at the bat?
          JP   .brick
          LD   VC, V0
          SUB  VC, bat            ; how far from its left end
          SNE  VF, 0
          JP   .move
          LD   VD, 5
          SUB  VD, VC
          SNE  VF, 0
          JP   .move
          LD   go_y, 255          ; the left half sends it left, the right half right
          LD   go_x, 255
          LD   VD, 2
          SUB  VD, VC
          SE   VF, 1
          LD   go_x, 1
          LD   VD, 1
          LD   ST, VD
          RET
.brick:   CALL find               ; is there a brick?
          SNE  VE, 0
          JP   .move
          CALL knock
          LD   VD, 0
          SUB  VD, go_y
          LD   go_y, VD
          RET
.move:    LD   I, falling         ; the old and the new dot in one picture
          SE   go_x, go_y
          LD   I, rising
          LD   VC, ball_x         ; its corner is the smaller x and the smaller y
          SE   go_x, 1
          LD   VC, V0
          LD   VD, ball_y
          SE   go_y, 1
          LD   VD, V1
          DRW  VC, VD, 2
          LD   ball_x, V0
          LD   ball_y, V1
          RET

; Looks for a brick at V0 and V1. VE is 0 if there is none; then VC is not to be used.
; Otherwise VC is its number.
find:     LD   VC, V0
          LD   VD, V1
          LD   VE, 0
          LD   V2, 20             ; below the wall?
          SUB  V2, VD
          SNE  VF, 0
          JP   .done
          LD   I, rows
          ADD  I, VD
          LD   V0, [I]
          SNE  V0, 255            ; between two rows?
          JP   .done
          LD   VE, VC
          SHR  VE, VE
          SHR  VE, VE
          SHR  VE, VE
          ADD  V0, VE
          LD   VE, V0             ; the number of the brick
          LD   I, wall
          ADD  I, VE
          LD   V0, [I]
          LD   V2, VE
          LD   VE, V0
          LD   V0, VC
          LD   VC, V2
          RET
.done:    LD   V0, VC
          RET

; Takes brick VC out of the wall.
knock:    LD   I, wall
          ADD  I, VC
          LD   V0, 0
          LD   [I], V0
          CALL brick
          ADD  bricks, -1
          LD   VD, 3
          LD   ST, VD
          CALL show_score
          ADD  score, 1
          SNE  score, 100
          LD   score, 0
          JP   show_score

; Draws brick VC, or takes it away.
brick:    LD   V0, 7
          AND  V0, VC
          SHL  V0, V0
          SHL  V0, V0
          SHL  V0, V0
          LD   V1, VC
          SHR  V1, V1
          SHR  V1, V1
          SHR  V1, V1
          LD   V2, V1             ; row 0, 1 or 2 is at 10, 13 or 16
          ADD  V1, V1
          ADD  V1, V2
          ADD  V1, 10
          LD   I, stone
          DRW  V0, V1, 2
          RET

build:    LD   VC, 0
.next:    LD   I, wall
          ADD  I, VC
          LD   V0, 1
          LD   [I], V0
          CALL brick
          ADD  VC, 1
          SE   VC, 24
          JP   .next
          LD   bricks, 24
          RET

show_score:
          LD   I, digits
          LD   B, score
          LD   V2, [I]
          LD   VD, 0
          LD   VE, 54
          LD   F, V1
          DRW  VE, VD, 5
          ADD  VE, 5
          LD   F, V2
          DRW  VE, VD, 5
          RET

show_lives:
          LD   V0, 0
          LD   V1, 1
          LD   I, hearts
          LD   V2, lives
          ADD  V2, V2
          ADD  I, V2
          DRW  V0, V1, 2
          RET

; For every y: the number of the first brick in the row, or 255.
rows:     DB   255, 255, 255, 255, 255, 255, 255, 255, 255, 255
          DB   0, 0, 255, 8, 8, 255, 16, 16, 255, 255, 255
hearts:   DB   %........, %........
          DB   %##......, %##......
          DB   %##.##..., %##.##...
          DB   %##.##.##, %##.##.##
stone:    DB   %#######., %#######.
dot:      DB   %#.......
falling:  DB   %#......., %.#......
rising:   DB   %.#......, %#.......
bat_all:  DB   %######..
bat_move: DB   %##....##
digits:   DS   3
wall:     DS   24
`;
