# ICE Breaker

Hack into a corporate network, grab the core payload and jack out before the
trace finds you. A turn-based puzzle: nothing happens until you move.

## How to play

- The network is a grid of nodes joined by links. You start on `IN`, at the left.
- Move along a link with the arrow keys or WASD, or click or tap a linked node.
  Linked nodes you can move to have a white ring.
- Reach `CORE`, on the right edge, to take the payload, then reach `OUT` to
  escape. `OUT` does nothing until you have the core.
- Every move adds 1 to the trace meter. If trace reaches 32, you are caught.
- Press R to start a new network at any time. After a round, click, tap or press
  R or Enter to play again.

### What the nodes hold

You can see `CORE` and `OUT` from the start. Every other node shows `?` until you
stand next to it; then its contents are shown, so you always know what you are
stepping into.

| Node   | Colour | What it does when you enter it                                  |
| ------ | ------ | --------------------------------------------------------------- |
| `ICE`  | red    | A security barrier: uses 1 decrypt and adds 2 more trace, once. |
| `!`    | red    | A trap: adds 4 more trace the first time.                       |
| `K`    | blue   | A decrypt key: +1 decrypt.                                      |
| `P`    | blue   | A proxy: takes 4 off the trace, never below 0.                  |
| `$`    | gold   | A data cache, worth points if you escape.                       |
| `CORE` | gold   | The payload you came for.                                       |

You start with 2 decrypts. Without one, ICE blocks the way. Once used, a node is
plain and costs only the move.

Every network can be beaten: before you see it, the game checks that the core
and the exit can be reached with your starting decrypts and trace, even if every
ICE and trap on the way hits you each time and you pick up nothing.

## Scoring

Caught means a score of 0. An escape scores:

| For                     | Points |
| ----------------------- | ------ |
| Escaping                | 100    |
| The core payload        | 50     |
| Each data cache         | 25     |
| Each trace point unused | 5      |
| Each decrypt left       | 10     |

So a short, quiet route scores more than a long one. A detour that only grabs
one data cache, and changes nothing else you score for, pays only if it costs
less than 5 trace. Keys you keep (10 points each) or proxies you take along the
way change that sum. Your score is saved to the carnival's score
board once, when the round ends.

## Files

- `game.ts`: the game logic (`generateNetwork`, `findRoute`, `createState`,
  `move`, `neighbourInDirection`, `finalScore`) and the `iceBreaker` entry, the
  default export the midway finds.
- `game.test.ts`: tests for the game logic, using a seeded random source.
