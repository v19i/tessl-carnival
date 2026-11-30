# Freeside Docking

Pilot a shuttle into four orbital docking ports, one after another. There is no
gravity, only inertia: once you are moving, you keep moving until you thrust the
other way.

## How to play

- **Keyboard:** `←` `→` or `A` `D` rotate the shuttle, `↑` or `W` fires the thruster.
- **Touch or mouse:** hold the rotate buttons in the bottom left and the
  `THRUST` button in the bottom right.
- Fly the shuttle's nose into the station's docking mouth, the bar across the
  front of the station. The dashed line is the approach to follow.
- Press Space or Enter, or tap, to go on to the next port after docking, and to
  play again when the round is over.

The four ports get harder: a still port, a port behind debris, a port that
drifts up and down, and a port that turns.

### Docking safely

The docking computer at the top of the screen shows three readings, each
against its limit. `OK` marks a reading within its limit, `NO` one that is over.

| Reading | Limit   | What it measures                                                                       |
| ------- | ------- | -------------------------------------------------------------------------------------- |
| Offset  | 6 px    | How far the nose is from the port's centre line (the strip in the middle of the mouth) |
| Angle   | 8°      | How far the shuttle's heading is from straight into the mouth                          |
| Speed   | 20 px/s | Speed relative to the docking mouth, which moves when the port does                    |

The line from the shuttle shows its velocity relative to the mouth. When the nose
touches the mouth with all three readings within their limits, you dock. If any
of them is over, the contact is an unsafe docking and the round ends.

The round also ends if you hit the station anywhere but the mouth, hit debris
(the jagged rocks), drift off the screen, or take more than 90 seconds on one port.

### Fuel

Each port gives you a full tank: 100 units on the first two ports, 110 on the
third and 120 on the fourth. The thruster burns 10 units a second. Fuel never
goes below zero, and an empty tank gives no thrust, though you can still rotate.

## Scoring

Each dock scores up to 300 points, 100 for each of:

- **Fuel:** the percentage of the port's tank you have left.
- **Precision:** 100, less a share for each reading. Each of offset, angle and
  speed costs up to a third of the 100, in proportion to how much of its limit
  it used at contact.
- **Time:** 100 at the start, falling evenly to 0 at 90 seconds.

Your score is the total of every port you docked. It is saved to the carnival's
score board once, when the round ends: after the last port, or after a crash.

The physics runs in fixed steps of 1/240 of a second, so the same game time
gives the same flight at any frame rate. Each frame hands the physics at most
50 ms, on purpose, so the shuttle doesn't jump after a stall or a background
tab. Below 20 frames a second the game runs slower than the clock, and the
90 second limit on a port stretches with it.

## Files

- `game.ts`: the game logic (`createState`, `step`, `readDock`, `checkDock`,
  `scoreDock`, `nextPort`, `takeFinalScore`, `buttonAt`, `keyboardInput`), the levels, and the
  `freesideDocking` entry, the default export the midway finds.
- `game.test.ts`: tests for the game logic.
