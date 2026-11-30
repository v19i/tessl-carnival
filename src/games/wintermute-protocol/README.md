# Wintermute Protocol

A mysterious AI transmits a hidden sequence of four symbols. Crack it in as few
attempts as you can.

## How to play

- The sequence is 4 symbols long, drawn from six: Λ Ψ Ω Σ Δ Φ. Symbols can
  repeat.
- Type a guess with keys `1` to `6`, delete with `Backspace` and send with
  `Enter`. Or click or tap the keypad at the bottom of the booth.
- After each guess the AI reports two counts, without saying which symbols
  they are:
  - **locked**: right symbol in the right place.
  - **drifting**: right symbol in the wrong place.
- Each symbol in the hidden sequence counts at most once. Against `Λ Ψ Ω Σ`, the
  guess `Λ Λ Λ Λ` is 1 locked and 0 drifting.
- You have 10 attempts. When the round ends the sequence is shown; click, tap
  or press `Enter` to play again.

## Scoring

Cracking the sequence scores 100 points, plus 50 for every attempt you did not
use: 550 on the first attempt, down to 100 on the tenth. Running out of attempts
scores 0. The score is saved to the carnival's score board once, when the round
ends.

## Files

- `game.ts`: the game logic (`createState`, `compareGuess`, `validateGuess`,
  `addSymbol`, `removeSymbol`, `submitGuess`, `scoreFor`, and the keypad and key
  mapping) and the `wintermuteProtocol` entry, the default export the midway
  finds.
- `game.test.ts`: tests for the game logic.
