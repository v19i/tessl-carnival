# Console Cowboy

A typing defence game. Hostile ICE constructs drift towards your cyberspace deck,
each carrying a short command. Type a construct's command to destroy it before it
breaches your deck. The commands are made up and do nothing outside the game.

## How to play

- Press Enter, or click or tap the game, to jack in.
- Type the command shown under a construct. Your first key locks onto a
  construct whose command starts with that letter. When several share that
  letter, it locks onto the one closest to your deck, and on a tie, the oldest.
  Every key after that goes to the locked construct until it's destroyed.
- Backspace, or the Release target button in the top right corner, drops the
  lock and clears that construct's progress, so your next key can pick another.
  The button is there for touch keyboards that don't send Backspace.
- A wrong key is an error. It breaks your streak, and the lock stays where it was.
  Keys that can't appear in a command, such as space or digits, are ignored, and
  so are keys while nothing is on screen.
- A construct that reaches your deck costs one of your 5 points of neural
  integrity and breaks your streak. Lose all 5 and the round ends.
- Every 6 constructs destroyed is a new level, up to level 10. Each level spawns
  constructs more often, makes them faster and, every other level, adds longer
  commands, with hyphens and dots at the top.
- Press Enter, or click or tap, on the game over screen to play again.
- On a touch screen, tap the game to open the keyboard.

Keys held with Ctrl, Alt or Cmd are left to the browser, and Enter only starts or
restarts a round, so no shortcut gets in the way of typing.

## Scoring

- Destroying a construct scores 10 points per character of its command, times
  your streak multiplier.
- Your streak counts correct keys in a row. The multiplier is ×1, plus 1 for every
  10 keys in the streak, up to ×5.
- When the round ends, you get an accuracy bonus of half your points times your
  accuracy (correct keys out of all keys that counted), so a perfect round earns
  +50%.

Your final score, bonus included, is saved to the carnival's score board once
when the round ends.

## Files

- `game.ts`: the game logic (`createState`, `begin`, `restart`, `typeChar`,
  `releaseTarget`, `hitsReleaseButton`, `step`, `chooseTarget`, `claimFinalScore`
  and the difficulty and scoring functions), the command list, and the
  `consoleCowboy` entry, the default export the midway finds.
- `game.test.ts`: tests for the game logic.
