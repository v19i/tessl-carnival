# Kuang Grade Mark II

Steer an icebreaker through layers of corporate ICE. Bounce the projectile off
your deflection bar and break every block to get to the next layer.

## How to play

- Move the bar with the left and right arrow keys or `A` and `D`. If the game
  loses focus while you hold a key, the bar stops. With a mouse,
  the bar follows the pointer; on a touch screen, drag along the game.
- Press `Space` or `Enter`, or click or tap, to launch the projectile off the bar.
- Where the projectile lands on the bar sets its angle: the centre sends it
  straight up, the ends send it off at up to 60 degrees.
- Missing the projectile costs one point of neural integrity. You start with 3,
  and the round ends when they're gone.
- Break every block to clear the layer. Layer 1 has 4 rows of ICE, and each
  layer after it has one more, up to 7 rows from layer 4. The ICE gets tougher
  up to layer 3 (see below), and from layer 4 on every layer has the same
  blocks. The projectile keeps getting faster for longer: 300 px/s on layer 1,
  45 px/s more per layer, up to 720 px/s from layer 11.
- On the game over screen, press `Space` or tap to play again.

## ICE

| Block     | Colour      | Hits | When it breaks                               |
| --------- | ----------- | ---- | -------------------------------------------- |
| Standard  | Blue        | 1    | Nothing                                      |
| Armored   | Lilac       | 2    | Nothing                                      |
| Black ICE | Red         | 3    | Nothing                                      |
| Widen     | Yellow, ◀ ▶ | 1    | The bar is 60% wider for 8 seconds           |
| Slow      | White, ○    | 1    | The projectile moves at 60% speed for 8 secs |

Armored ICE shows from layer 2 and black ICE from layer 3. Blocks that take
more than one hit show a notch for every hit they have left. Active effects
show at the bottom left with a bar for the time left, and end when a layer is
cleared.

## Scoring

- Every hit on a block scores 10 points, even when the block doesn't break.
- Clearing a layer scores 100 points times the layer's number: 100 for layer
  1, 200 for layer 2, and so on.

Your final score is saved to the carnival's score board once, when the round
ends.

## Files

- `game.ts`: the game logic (`createState`, `createLayer`, `launch`,
  `movePaddleTo`, `reflectOffPaddle`, `hitBlock`, `step`, `takeFinalScore`) and
  the `kuangGradeMarkII` entry, the default export the midway finds. The
  projectile moves at most 4 px between collision checks, so it can't pass
  through a block at any speed.
- `game.test.ts`: tests for the game logic.
