---
name: add-carnival-game
description: Add a new game to the Tessl Carnival midway, following the water cannon pattern and the house rules. Use when asked to build, add or create a carnival game or booth, such as ring toss, whack-a-mole or hook a duck.
---

# Add a carnival game

Every game is a booth in its own folder, built the same way as the water cannon.
Read `src/games/water-cannon/game.ts` first: it is the pattern to copy. The
steps below cover how a game is built; the creative direction after them covers
how it should look and feel.

## Steps

1. **Pick the idea.** Name the one core mechanic and how a round ends before you
   write code, and check them against the creative direction below.
2. **Pick the id.** Kebab-case, short and plain, such as `ring-toss`. The folder,
   the `id` and the URL (`#/play/ring-toss`) all use it.
3. **Create the folder** `src/games/<game-id>/` with three files:
   - `game.ts`
   - `game.test.ts`
   - `README.md`
4. **Write the logic as plain functions** in `game.ts`: a `createState()` and
   functions like `step(state, dt)` and the player's actions. Export them, and
   keep them free of the canvas and the DOM so Vitest can run them.
5. **Export the game** from `game.ts`, as a named export and as the default
   export. The default export is how the midway finds it:

   ```ts
   export const ringToss: CarnivalGame = {
     id: 'ring-toss',
     name: 'Ring Toss',
     description: 'One sentence for the midway.',
     start(canvas) {
       // size the canvas from theme.canvas, add listeners, start the loop
       return () => {
         // cancel the animation frame and remove the listeners
       };
     },
   };

   export default ringToss;
   ```

6. **Report the score once per round** with `recordScore(ringToss.id, score)`
   from `src/carnival`, when the round ends. Never use local storage directly.
7. **Draw with the theme.** Every colour is `theme.colors.*` and every font is
   `canvasFont(...)`. If the game needs a colour the theme lacks, use the closest
   theme colour and say so in the pull request. Adding a colour to
   `src/carnival/theme.ts` is its own change, never part of a game's.
8. **Don't touch `src/games/index.ts`.** It finds every folder whose `game.ts`
   has a default export, so the new game registers itself.
9. **Test the logic** in `game.test.ts`: the starting state, scoring, how a round
   ends, and any edge the README promises.
10. **Write the README:** how to play, how scoring works and the files in the folder.
11. **Run `npm run format`, then `npm run check`,** and fix anything it
    reports. If you can open a browser, also run `npm run dev`, walk to the new
    booth and play a round.

## Creative direction

The carnival is moving to a Neuromancer look: a literary 1980s cyberpunk midway
where each booth is a small slice of cyberspace. Use these principles for every
new game, whatever its mechanic. They shape how a game looks and plays; the
engineering rules above and in `AGENTS.md` still decide how it is built.

### Look

- **Literary 1980s cyberpunk.** Think console cowboys, black ice and data
  running through the matrix, told with restraint. Names, descriptions and
  on-screen words stay short and evocative, never jokey or wordy.
- **Geometric wireframes.** Build targets, players and scenery from lines, grids
  and simple polygons drawn with canvas paths, not detailed illustration or
  image assets. Thin luminous strokes on a dark surface.
- **Readable CRT-like typography.** Text should feel like a terminal readout,
  but legibility comes first: use `canvasFont(...)` sizes as they are, keep
  scores and messages steady and high in contrast, and never blur, shake or
  scan-line the text a player has to read.
- **Restrained glitches.** A glitch marks an event, such as a hit, a miss or the
  end of a round. Keep it brief, a few frames of offset or flicker, and never
  let it hide the play area, the score or the timer. No constant noise and no
  large flashing areas.
- **Clear semantic colour signals.** Each colour means one thing and keeps that
  meaning across games: the accent for what the player controls or should aim
  at, danger for what costs them, muted for the background and inactive
  things. Never let colour carry a signal alone: pair it with a shape or a label,
  so the game still reads without colour.

### Play

- **One core mechanic.** A player understands the whole game from the booth
  card and the first few seconds. Add variety by changing speed, timing or
  placement, not by adding a second mechanic.
- **Short, replayable rounds.** A round lasts well under a minute, ends on its
  own (a timer, a number of tries or a single mistake), and starting again is
  one key or tap away.
- **Understandable failure.** When something goes wrong, the player can see why:
  show what hit them or what they missed, and give the end of the round a clear
  reason such as "Time's up" or "Traced by ICE".
- **Visible scoring.** The score is on screen the whole round, every point
  shows where it came from, and the final score is the one that goes to
  `recordScore`.
- **Keyboard and touch where appropriate.** Support the keyboard for every game,
  and pointer or touch input when the mechanic suits it (aiming, tapping
  targets). Say the controls on screen before the round starts, and in the
  README.

### The theme while #4 is open

Issue #4 brings the Neuromancer colours and fonts into `src/carnival/theme.ts`.
Until it lands, draw with the theme tokens that exist today and pick them by
meaning: `background` and `surface` for the dark field, `text` and `muted` for
words and wireframe detail, `accent` for what the player controls or aims at,
`danger` for what costs them. Don't add colours or fonts in a game to get the
look early: step 7 above still holds, and the game picks up the new look when
the theme changes.

## Done when

- The game shows on the midway and is playable at `#/play/<game-id>`.
- Its best score shows on the midway after a round.
- `npm run check` passes, including the registry test that every game folder
  is registered.
