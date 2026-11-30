# Black ICE

Hostile ICE constructs close in on your neural connection from every side.
Spend processing on Pierce, Pulse and Shield to keep it alive as long as you can.

## How to play

- The briefing screen shows the threats and abilities. Click, tap or press Enter to start.
- Pick an ability with `1`, `2` or `3`, or by clicking or tapping its button at the
  bottom. Then click or tap the field to deploy it there.
- `3`, `Space` or the Shield button raises the Shield at once.
- The run ends when neural integrity reaches zero. Click, tap or press Enter to run again.

## Abilities

All three share one processing pool: 100 at most, regaining 12 per second.

| Key | Ability | Cost | Cooldown | Effect                                                  |
| --- | ------- | ---- | -------- | ------------------------------------------------------- |
| `1` | Pierce  | 15   | 0.25 s   | 2 damage to the threat under the pointer                |
| `2` | Pulse   | 35   | 1 s      | 1 damage to every threat within 80 px of the pointer    |
| `3` | Shield  | 50   | 8 s      | For 3 s, threats that reach the core break without harm |

A Pierce with no threat under the pointer does nothing and costs nothing. A button
shows its cost, dims when you can't afford it and fills back in as its cooldown ends.

## Threats

Threats spawn just off screen and fly straight at the core. Waves come every 1.6 s
at first, 0.02 s sooner for every second survived, down to one every 0.5 s.

| Threat  | Shape    | HP  | Speed   | Damage | Points | Arrives                   |
| ------- | -------- | --- | ------- | ------ | ------ | ------------------------- |
| Drone   | triangle | 1   | 90 px/s | 10     | 10     | from the start            |
| Swarm   | square   | 1   | 45 px/s | 5      | 5      | after 10 s, in packs of 4 |
| Breaker | hexagon  | 4   | 30 px/s | 30     | 30     | after 20 s                |

Integrity starts at 100 and never drops below 0.

## Scoring

Your score is 2 points for every whole second survived, plus the points for every
threat you destroy. A threat broken on the Shield scores nothing. Your final score
is saved to the carnival's score board once, when the run ends.

## Files

- `game.ts`: the game logic (`createState`, `begin`, `step`, `deploy`, `spawnWave`,
  `score`, `takeFinalScore`) and the `blackIce` entry, the default export the
  midway finds.
- `game.test.ts`: tests for the game logic.
