# Cyberspace Deck Repair

A damaged Ono-Sendai deck is overheating. Turn its circuit tiles to route power
from the source to every output terminal before the heat meter fills.

## How to play

- Click a tile to turn it a quarter turn clockwise. Or use the arrow keys to pick
  a tile (a dashed frame marks it) and press Space or Enter to turn it. The keys
  leave focused links and buttons alone, so Tab to **Back to the midway** and
  Enter still takes you back.
- The **source** is the round tile with a lightning bolt. Each **output** is a
  square terminal: a flat line while it has no power, a tick once it does. Both
  have a double frame and never turn.
- A trace with power is thick and solid with a bright core. A trace without power
  is thin and dashed, so you can tell them apart without relying on colour.
- Power every output before the heat meter fills, and the board is repaired. Some
  tiles are loose decoys that no circuit needs.
- A round is up to five boards. Each has a bigger grid, more outputs or both:

  | Board | Grid | Outputs | Heat limit |
  | ----- | ---- | ------- | ---------- |
  | 1     | 4×4  | 1       | 30 s       |
  | 2     | 5×5  | 2       | 40 s       |
  | 3     | 6×6  | 2       | 45 s       |
  | 4     | 6×6  | 3       | 50 s       |
  | 5     | 7×7  | 3       | 55 s       |

- The round ends when the heat meter fills (a meltdown) or after the fifth board.
  Click or press Space on the end screen to play again.

Every board is built from a known solution: a random tree of traces grows from
the source to the outputs, the cells it doesn't use get decoy tiles, and then
every tile that can turn is turned a random number of times. So every board can
be solved. **Par** is the fewest turns that take the scrambled board back to that
known solution.

## Scoring

Each repaired board scores:

- **Circuit:** 100 points per output.
- **Time:** 5 points for every second left on the heat meter, rounded up.
- **Efficiency:** 100 points, less 10 for every move over par, never below 0.

A meltdown scores nothing for that board, but keeps the points from the boards
already repaired. Your round's total is saved to the carnival's score board once,
when the round ends.

## Files

- `game.ts`: the game logic (`generateBoard`, `createState`, `rotateTile`, `step`,
  `scoreBoard`, `poweredTiles`, `takeFinalScore`) and the `cyberspaceDeckRepair`
  entry, the default export the midway finds.
- `game.test.ts`: tests for the game logic.
