# Cyberspace Intrusion

Jack into a corporate data matrix and claim its territory, one trace at a time,
while hostile ICE roams the space you haven't claimed yet.

## How to play

- Move with the arrow keys or WASD. You start on the matrix's safe perimeter.
  If the window loses focus, the runner stops and waits for a fresh key press.
- On safe ground you can walk any edge where claimed ground meets open space.
  You can't walk through the middle of claimed ground.
- Step off the edge into open space to start a trace. Get back to safe ground to
  close it and capture territory.
- While tracing you can't cross your own trace or double back over it. A move
  onto your trace is blocked.
- The ICE (red wireframe triangles) bounces around open space and off claimed
  ground. If it touches your trace, even passing over it between frames, or you while you're tracing, the trace is cut:
  you lose a life, the trace is wiped and you go back to where it started. ICE can't
  touch you on safe ground.
- Claim 75% of the matrix to clear the level. The next level starts with a fresh
  matrix and one more, faster ICE (up to five).
- You have 3 lives. The round ends when you lose the last one. Press Enter, Space
  or click to play again.

On screen, open space is a dim grid, claimed ground is solid and hatched, the safe
edge is a bright outline, your unfinished trace is gold and the ICE is red.

## Capturing

When a trace closes, its cells are claimed, then every open region with no ICE in
it is claimed too. Regions with ICE stay open. Only open cells are ever claimed, so
no cell is counted twice.

## Scoring

- **Area:** 1 point for each cell a capture claims, the trace included.
- **Efficiency:** 10 points for every whole multiple of the trace's length beyond the
  first. A 6-cell trace that claims 42 cells is 7 times its length, so it earns
  6 × 10 = 60 bonus points.
- Area and efficiency points are both multiplied by the level.
- **Level clear:** 500 × the level you cleared.

Your final score is saved to the carnival's score board once, when the round ends.

## Files

- `game.ts`: the game logic (`createState`, `movePlayer`, `closeTrace`, `moveIce`,
  `step`, `scoreForCapture` and friends) and the `cyberspaceIntrusion` entry, the
  default export the midway finds.
- `game.test.ts`: tests for the game logic.
