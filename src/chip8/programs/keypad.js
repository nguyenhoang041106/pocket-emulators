export const KEYPAD = String.raw`; KEYPAD
; Shows the sixteen keys and marks the ones that are held down.

machine chip8
speed 60

key = V0      ; the key that is looked at
x = V1
y = V2
was = V3      ; whether it was marked before
is = V4       ; whether it is held now

          CLS
          LD   key, 0
draw:     CALL place
          LD   F, key          ; I points at the picture of the digit
          ADD  x, 2
          ADD  y, 1
          DRW  x, y, 5
          ADD  key, 1
          SE   key, 16
          JP   draw

look:     LD   key, 0
.one:     LD   is, 1
          SKP  key
          LD   is, 0
          LD   I, marks        ; was it held the last time?
          ADD  I, key
          LD   V5, key         ; V0 is needed for a moment
          LD   V0, [I]
          LD   was, V0
          LD   key, V5
          SNE  is, was
          JP   .same

          CALL place           ; drawing the mark again takes it away
          LD   I, mark
          DRW  x, y, 7
          LD   I, marks        ; remember it
          ADD  I, key
          LD   V5, key
          LD   V0, is
          LD   [I], V0
          LD   key, V5
          LD   V6, 4
          SE   is, 0
          LD   ST, V6
.same:    ADD  key, 1
          SE   key, 16
          JP   .one
          JP   look

; Where the key is, in x and y.
place:    LD   I, places
          ADD  I, key
          ADD  I, key
          LD   V5, key
          LD   V1, [I]
          LD   y, V1
          LD   x, V0
          LD   key, V5
          RET

mark:     DB   %########, %########, %########, %########, %########, %########, %########

; 1 2 3 C
; 4 5 6 D
; 7 8 9 E
; A 0 B F
places:   DB   24, 24,  14, 0,  24, 0,  34, 0
          DB   14, 8,   24, 8,  34, 8,  14, 16
          DB   24, 16,  34, 16, 14, 24, 34, 24
          DB   44, 0,   44, 8,  44, 16, 44, 24
marks:    DS   16
`;
