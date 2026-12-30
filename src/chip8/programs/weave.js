export const WEAVE = String.raw`; WEAVE
; Fills the picture with random threads, waits a little and begins again.
; A good first program to change: try other pictures for the two tiles.

machine chip8

x = V0
y = V1
which = V2

start:    CLS
          LD   x, 0
          LD   y, 0

next:     LD   I, left        ; I points at the picture to draw
          RND  which, 1       ; 0 or 1
          SE   which, 0       ; skips the next line for 0
          LD   I, right
          DRW  x, y, 4        ; four rows from I on, at x and y

          ADD  x, 4
          SE   x, 64          ; the end of the row?
          JP   next
          LD   x, 0
          ADD  y, 4
          SE   y, 32          ; the bottom of the picture?
          JP   next

          LD   V3, 90         ; wait for 90 frames, which is 1.5 seconds
          LD   DT, V3
.wait:    LD   V3, DT
          SE   V3, 0
          JP   .wait
          JP   start

left:     DB   %#.......
          DB   %.#......
          DB   %..#.....
          DB   %...#....

right:    DB   %..#.....
          DB   %.#......
          DB   %#.......
          DB   %...#....
`;
