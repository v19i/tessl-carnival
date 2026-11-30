# Flatline

A digital personality was stored on a ROM cartridge, and the cartridge is
failing. Rebuild the memory one sequence of fragments at a time.

## How to play

- Watch the fragments flash up one at a time in the middle of the screen.
- When playback ends, enter the same fragments in the same order: press keys
  `1` to `6`, or click or tap the six pads along the bottom. Each pad shows its
  shape and its number.
- Every fragment has its own shape (circle, triangle, square, diamond, cross
  and star) and number, so colour is never the only way to tell them apart.
- From round 3, playback mixes in interference: hollow, dashed fragments struck
  through with a line and labelled `NOISE: IGNORE`. Leave them out of your
  answer. Rounds 3 and 4 have one, rounds 5 and 6 two, and round 7 on three.
- Round 1 has 3 fragments, and each round after a success adds one more.
- You have 3 lives. A wrong fragment costs a life, breaks your streak and
  replays the round with a new sequence of the same length. Losing the last
  life ends the run.
- On the game over screen, click, tap or press `Enter` or `Space` to play again.

## Scoring

- A restored sequence scores 10 points per fragment, plus 5 points for every
  sequence already in your current streak.
- The top of the screen shows your streak, your accuracy (the share of your
  inputs that were right) and how much of the memory is reconstructed: 10%
  for each restored sequence, up to 100%.
- Your final score is saved to the carnival's score board once, when the run
  ends: on the input that loses the last life, so restarting or leaving straight
  away keeps it.

## Files

- `game.ts`: the game logic (`createState`, `buildRound`, `step`, `press`,
  `enter`, `scoreForSequence`, `accuracy`, `reconstruction`, `reportScore`) and the
  `flatline` entry, the default export the midway finds. Sequences come from a
  seeded generator, so the same seed always plays the same run.
- `game.test.ts`: tests for the game logic, for cleanup when the game stops,
  and for the score surviving a restart or stop straight after the run ends.
