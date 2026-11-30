# Molly's Run

A top-down stealth game. Slip into the corporate building, steal the data
cartridge from the vault and reach the exit without being seen.

## How to play

- The run opens on a briefing. Press Enter, Space or click to start.
- Move with the arrow keys or WASD. Walls stop you.
- Press Shift or Space to fire your **reflex sprint** augmentation: you move
  1.8 times as fast for 3 seconds, then it takes 10 seconds to recharge. The HUD
  shows when it is ready.
- Grab the amber **data cartridge** in the vault, the narrow room in the middle of
  the north wing, then reach the **EXIT** in the south-west corner. The exit does
  nothing until you have the cartridge, and its outline turns green once you do.
- Green **data shards** are optional and worth extra points.
- Press Enter or click on the end screen to run it again.

## Guards, cameras and alerts

- Three guards walk fixed patrol routes, pausing for a second at each corner.
  Two cameras sweep back and forth between fixed angles. Everything moves the
  same way every run.
- Each guard and camera has a vision cone drawn on the map. Walls block it, and
  the drawn cone stops at walls too. A cone turns red while it sees you.
- While anyone sees you, the red suspicion meter above you fills. It takes 0.8
  seconds of being watched to fill it, and it drains while nobody is watching.
  Walking into a guard fills it at once, whichever way the guard faces.
- When the meter fills you are **spotted**: the alert level goes up by one, and
  you get 2.5 seconds of grace before the next detection can build. Every alert
  makes the guards walk 30% faster.
- At alert 3 you are caught and the run ends. It also ends if the 120 second
  clock runs out.

There is no combat. A route that never gets seen exists: wait for the corridor
guard to walk east, slip into the vault behind him, wait a moment for the
corridor camera to sweep away from the vault door, then head back west along the
corridor to the exit.

## Scoring

Only an escape scores. A caught or timed out run scores 0.

| Part        | Points                                                |
| ----------- | ----------------------------------------------------- |
| Escape      | 1000                                                  |
| Speed       | 5 for every whole second left on the 120 second clock |
| Stealth     | 500 at alert 0, 250 at alert 1, 0 at alert 2          |
| Data shards | 200 each                                              |

Every finished run's score, escaped or not, goes to the carnival's score board
once, when the run ends.

## Files

- `game.ts`: the level, the game logic (`createState`, `step`, `movePlayer`,
  `moveGuard`, `cameraFacing`, `canSee`, `activateSprint`, `scoreFor`,
  `reportScore`, `restart`) and the `mollysRun` entry, the default export the
  midway finds.
- `game.test.ts`: tests for the game logic, including a full run that escapes
  without being seen on any step, and holding two keys for one direction.
- `README.md`: this file.
