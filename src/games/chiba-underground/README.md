# Chiba Underground

Run black-market goods between the districts of a neon city for 20 turns, and
finish with the highest net worth you can.

## How to play

- You start in Ninsei Strip with 2000 credits and a hold for 20 units.
- Five commodities trade: data, ROM cartridges, implants, icebreakers and AI
  constructs. Each market shows its price, its stock and how many you hold.
- Buying needs the credits, the market's stock and room in your hold. You can
  only sell what you hold. Buying and selling never use a turn.
- Travelling to another district uses a turn, and so does ending the turn where
  you are. Every new turn brings new prices and stock.
- On the last turn you can't travel: sell what you want, then end the turn to
  cash out.

### Controls

| Keyboard    | Touch or mouse          | Does                                |
| ----------- | ----------------------- | ----------------------------------- |
| Up / Down   | Tap a row               | Pick a commodity                    |
| B / Shift+B | BUY / Shift+click BUY   | Buy one / buy as many as you can    |
| S / Shift+S | SELL / Shift+click SELL | Sell one / sell all you hold        |
| 1 to 5      | Tap a district          | Travel there (uses a turn)          |
| E           | END TURN                | Wait a turn (on the last, cash out) |
| R           | Tap after the round     | Start a new round                   |

### Events

When a new turn starts, the market you're in may have an event:

- **Shortage:** one commodity's price doubles and its stock drops to 2 at most.
- **Rare deal:** one commodity sells at 40% of its price.
- **Corporate scrutiny:** you're fined 10% of the local value of the
  icebreakers and AI constructs you carry. The fine comes out of your credits,
  and whatever you can't pay becomes debt.

## Scoring

Your score is your net worth when the round ends:

```txt
credits + what your goods sell for at the final market's prices - debt
```

The game over screen shows each part. The score is saved to the carnival's
score board once per finished round.

## Files

- `game.ts`: the game logic (`createState`, `buy`, `sell`, `travel`, `endTurn`,
  `applyEvent`, `netWorth` and the seeded random generator) and the
  `chibaUnderground` entry, the default export the midway finds.
- `game.test.ts`: tests for the game logic.
