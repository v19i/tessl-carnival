import { describe, expect, it } from 'vitest';
import {
  CAPACITY,
  COMMODITIES,
  DISTRICTS,
  STARTING_CREDITS,
  TURNS,
  applyEvent,
  buttonAt,
  buttons,
  buy,
  createState,
  endTurn,
  held,
  liquidationValue,
  maxBuy,
  netWorth,
  perform,
  sell,
  travel,
  turnsLeft,
  type ChibaState,
} from './game';

function withMarket(state: ChibaState, price: number, stock: number): ChibaState {
  for (const c of COMMODITIES) {
    state.market.prices[c.id] = price;
    state.market.stock[c.id] = stock;
  }
  return state;
}

describe('chiba underground', () => {
  it('starts on turn 1 with credits, an empty hold and a stocked market', () => {
    const state = createState(7);
    expect(state.turn).toBe(1);
    expect(turnsLeft(state)).toBe(TURNS - 1);
    expect(state.cash).toBe(STARTING_CREDITS);
    expect(held(state)).toBe(0);
    expect(state.phase).toBe('playing');
    for (const c of COMMODITIES) {
      expect(state.market.prices[c.id]).toBeGreaterThan(0);
      expect(state.market.stock[c.id]).toBeGreaterThan(0);
    }
  });

  it('buys and sells at the market price without using a turn', () => {
    const state = withMarket(createState(), 100, 10);
    expect(buy(state, 'data', 3)).toBe(true);
    expect(state.cash).toBe(STARTING_CREDITS - 300);
    expect(state.inventory.data).toBe(3);
    expect(state.market.stock.data).toBe(7);
    expect(sell(state, 'data', 2)).toBe(true);
    expect(state.cash).toBe(STARTING_CREDITS - 100);
    expect(state.inventory.data).toBe(1);
    expect(state.market.stock.data).toBe(9);
    expect(state.turn).toBe(1);
  });

  it('refuses to buy beyond credits, stock or hold space', () => {
    const state = withMarket(createState(), 100, 10);
    expect(buy(state, 'data', 11)).toBe(false); // stock
    state.market.prices.rom = 1000;
    expect(buy(state, 'rom', 3)).toBe(false); // credits
    state.cash = 1_000_000;
    state.market.stock.implants = 100;
    expect(maxBuy(state, 'implants')).toBe(CAPACITY);
    expect(buy(state, 'implants', CAPACITY + 1)).toBe(false); // hold
    expect(buy(state, 'implants', CAPACITY)).toBe(true);
    expect(buy(state, 'data', 1)).toBe(false);
    expect(held(state)).toBe(CAPACITY);
  });

  it('never trades zero, negative or fractional quantities, or more than you hold', () => {
    const state = withMarket(createState(), 100, 10);
    expect(buy(state, 'data', 0)).toBe(false);
    expect(buy(state, 'data', -2)).toBe(false);
    expect(buy(state, 'data', 1.5)).toBe(false);
    expect(sell(state, 'data', 1)).toBe(false);
    buy(state, 'data', 2);
    expect(sell(state, 'data', 3)).toBe(false);
    expect(sell(state, 'data', -1)).toBe(false);
    expect(state.inventory.data).toBe(2);
    expect(state.cash).toBe(STARTING_CREDITS - 200);
  });

  it('uses a turn to travel, but not to the district you are in', () => {
    const state = createState();
    expect(travel(state, 0)).toBe(false);
    expect(travel(state, DISTRICTS.length)).toBe(false);
    expect(state.turn).toBe(1);
    expect(travel(state, 2)).toBe(true);
    expect(state.district).toBe(2);
    expect(state.turn).toBe(2);
    expect(endTurn(state)).toBe(true);
    expect(state.turn).toBe(3);
    expect(state.district).toBe(2);
  });

  it('plays the same round from the same seed', () => {
    const play = (seed: number) => {
      const state = createState(seed);
      const log: unknown[] = [];
      for (let i = 0; i < TURNS; i++) {
        log.push(structuredClone(state.market), state.event);
        if (i % 2 === 0) travel(state, (state.district + 1) % DISTRICTS.length);
        else endTurn(state);
      }
      return log;
    };
    expect(play(42)).toEqual(play(42));
    expect(play(42)).not.toEqual(play(43));
  });

  it('changes prices from turn to turn', () => {
    const state = createState(3);
    const before = { ...state.market.prices };
    endTurn(state);
    expect(state.market.prices).not.toEqual(before);
  });

  it('ends the round after the last turn, and blocks travel on it', () => {
    const state = createState();
    for (let i = 1; i < TURNS; i++) endTurn(state);
    expect(state.turn).toBe(TURNS);
    expect(turnsLeft(state)).toBe(0);
    expect(state.phase).toBe('playing');
    expect(travel(state, 1)).toBe(false);
    expect(endTurn(state)).toBe(true);
    expect(state.phase).toBe('over');
    expect(buy(state, 'data')).toBe(false);
    expect(endTurn(state)).toBe(false);
  });

  it('values the final round as credits plus goods at local prices, minus debt', () => {
    const state = withMarket(createState(), 50, 10);
    buy(state, 'data', 4);
    state.market.prices.data = 80;
    state.debt = 30;
    expect(liquidationValue(state)).toBe(320);
    expect(netWorth(state)).toBe(STARTING_CREDITS - 200 + 320 - 30);
  });

  it('doubles the price and cuts the stock in a shortage', () => {
    const state = withMarket(createState(), 100, 10);
    applyEvent(state, { kind: 'shortage', commodity: 'implants' });
    expect(state.market.prices.implants).toBe(200);
    expect(state.market.stock.implants).toBe(2);
    expect(state.message).toContain('Shortage');
  });

  it('drops the price to 40% on a rare opportunity', () => {
    const state = withMarket(createState(), 100, 10);
    applyEvent(state, { kind: 'opportunity', commodity: 'constructs' });
    expect(state.market.prices.constructs).toBe(40);
  });

  it('takes a scrutiny fine from credits, and owes what you cannot pay', () => {
    const state = createState();
    state.cash = 100;
    applyEvent(state, { kind: 'scrutiny', fine: 60 });
    expect(state.cash).toBe(40);
    expect(state.debt).toBe(0);
    applyEvent(state, { kind: 'scrutiny', fine: 100 });
    expect(state.cash).toBe(0);
    expect(state.debt).toBe(60);
  });

  it('fines scrutiny on contraband only', () => {
    // Play seeded rounds until scrutiny comes up while carrying goods.
    for (let seed = 1; seed < 500; seed++) {
      const state = withMarket(createState(seed), 100, 10);
      state.cash = 10_000;
      buy(state, 'data', 5);
      buy(state, 'icebreakers', 2);
      for (let turn = 1; turn < TURNS && state.event.kind !== 'scrutiny'; turn++) endTurn(state);
      if (state.event.kind === 'scrutiny') {
        expect(state.event.fine).toBe(Math.round(2 * state.market.prices.icebreakers * 0.1));
        return;
      }
    }
    throw new Error('no scrutiny in 500 seeds');
  });

  it('maps taps on the board to actions', () => {
    for (const b of buttons()) {
      expect(buttonAt(b.x + b.w / 2, b.y + b.h / 2)?.action).toEqual(b.action);
    }
    const state = withMarket(createState(), 100, 10);
    const buyData = buttons().find((b) => b.action.kind === 'buy' && b.action.index === 0)!;
    expect(perform(state, buyData.action, 3)).toBe(0);
    expect(state.inventory.data).toBe(1);
    perform(state, buyData.action, 0, true);
    expect(state.inventory.data).toBe(10);
    perform(state, { kind: 'sell', index: 0 }, 0, true);
    expect(state.inventory.data).toBe(0);
  });
});
