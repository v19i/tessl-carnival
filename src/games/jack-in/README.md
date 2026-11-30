# Jack In

Jack into cyberspace and ride an endless wireframe data tunnel. Dodge the
security constructs (ICE), grab the glowing data packets and keep your neural
integrity above zero for as long as you can.

## How to play

- The tunnel has five lanes. Rows of ICE, data packets and icebreakers come at
  you down the tunnel.
- **Keyboard:** the left and right arrows (or `A` and `D`) move you one lane.
- **Touch or mouse:** tap the left half of the game to move left, the right half
  to move right.
- Whatever is in your lane when a row reaches you is what you hit or collect.
- You start with 3 neural integrity. Each piece of ICE you hit costs 1. The
  round ends when it reaches zero.
- On the game over screen, press `Space` or `Enter`, or tap, to jack in again.

## Scoring

- **Data packet** (yellow diamond): 10 points times your multiplier. Each packet
  you collect raises the multiplier by one for the next: x1, x2, x3 and so on,
  up to x8. A packet that goes by in another lane doesn't change it.
- **Hitting ICE** (red block): costs 1 neural integrity and resets the
  multiplier to x1.
- **Icebreaker** (blue ring): runs for 5 seconds. While it runs, ICE in your
  lane breaks for 25 points instead of damaging you, and the multiplier stays.
  Collecting another icebreaker starts the 5 seconds again.

Your final score is saved to the carnival's score board when the round ends.

## Difficulty

The level goes up every 15 seconds, up to level 10. Each level the tunnel gets
faster, the rows come closer together and a row can hold more ICE. Every row
always leaves a way through: from every lane that was safe in the row before,
a safe lane is at most one move away, and rows reach you at least 0.45 seconds
apart.

## Files

- `game.ts`: the game logic (`createState`, `move`, `step`, `resolveCell`,
  `generateRow`, `leavesSafeLane`, `finishRound`) and the `jackIn` entry, the
  default export the midway finds.
- `game.test.ts`: tests for the game logic, row generation and cleanup.
