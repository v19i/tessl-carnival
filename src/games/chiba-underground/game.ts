import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

export const TURNS = 20;
export const STARTING_CREDITS = 2000;
export const CAPACITY = 20;
/** Share of the contraband you carry that corporate scrutiny takes as a fine. */
export const FINE_RATE = 0.1;

export const COMMODITIES = [
  { id: 'data', name: 'Data', base: 40, maxStock: 30 },
  { id: 'rom', name: 'ROM cartridges', base: 120, maxStock: 20 },
  { id: 'implants', name: 'Implants', base: 350, maxStock: 12 },
  { id: 'icebreakers', name: 'Icebreakers', base: 900, maxStock: 8, contraband: true },
  { id: 'constructs', name: 'AI constructs', base: 2400, maxStock: 4, contraband: true },
] as const;

export type CommodityId = (typeof COMMODITIES)[number]['id'];

export const DISTRICTS = ['Ninsei Strip', 'Chiba Docks', 'Night Market', 'Arcology', 'Freeside'];

export type MarketEvent =
  | { kind: 'none' }
  | { kind: 'shortage'; commodity: CommodityId }
  | { kind: 'opportunity'; commodity: CommodityId }
  | { kind: 'scrutiny'; fine: number };

export interface Market {
  prices: Record<CommodityId, number>;
  stock: Record<CommodityId, number>;
}

export interface ChibaState {
  /** The random generator's state; the same seed plays the same round. */
  seed: number;
  /** The turn being played, from 1 to TURNS. */
  turn: number;
  district: number;
  cash: number;
  /** Fines you could not pay in cash; subtracted from your net worth. */
  debt: number;
  inventory: Record<CommodityId, number>;
  market: Market;
  event: MarketEvent;
  message: string;
  phase: 'playing' | 'over';
}

function emptyRecord(): Record<CommodityId, number> {
  return { data: 0, rom: 0, implants: 0, icebreakers: 0, constructs: 0 };
}

/** A small seeded generator (mulberry32), so rounds are reproducible. */
export function nextRandom(state: ChibaState): number {
  state.seed = (state.seed + 0x6d2b79f5) >>> 0;
  let t = state.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Prices land between 60% and 140% of each commodity's base price. */
export function rollMarket(state: ChibaState): Market {
  const market: Market = { prices: emptyRecord(), stock: emptyRecord() };
  for (const c of COMMODITIES) {
    market.prices[c.id] = Math.max(1, Math.round(c.base * (0.6 + nextRandom(state) * 0.8)));
    market.stock[c.id] = 1 + Math.floor(nextRandom(state) * c.maxStock);
  }
  return market;
}

export function createState(seed = 1): ChibaState {
  const state: ChibaState = {
    seed: seed >>> 0,
    turn: 1,
    district: 0,
    cash: STARTING_CREDITS,
    debt: 0,
    inventory: emptyRecord(),
    market: { prices: emptyRecord(), stock: emptyRecord() },
    event: { kind: 'none' },
    message: `You arrive at ${DISTRICTS[0]} with ${STARTING_CREDITS} credits.`,
    phase: 'playing',
  };
  state.market = rollMarket(state);
  return state;
}

export function held(state: ChibaState): number {
  return COMMODITIES.reduce((sum, c) => sum + state.inventory[c.id], 0);
}

export function turnsLeft(state: ChibaState): number {
  return TURNS - state.turn;
}

/** The most units of a commodity you can buy now: limited by stock, credits and hold space. */
export function maxBuy(state: ChibaState, id: CommodityId): number {
  if (state.phase !== 'playing') return 0;
  return Math.max(
    0,
    Math.min(
      state.market.stock[id],
      Math.floor(state.cash / state.market.prices[id]),
      CAPACITY - held(state),
    ),
  );
}

function validQuantity(quantity: number): boolean {
  return Number.isInteger(quantity) && quantity > 0;
}

/** Buys `quantity` units, or nothing at all. Trading never uses a turn. */
export function buy(state: ChibaState, id: CommodityId, quantity = 1): boolean {
  if (!validQuantity(quantity) || quantity > maxBuy(state, id)) return false;
  state.cash -= state.market.prices[id] * quantity;
  state.market.stock[id] -= quantity;
  state.inventory[id] += quantity;
  return true;
}

/** Sells `quantity` units you hold, or nothing at all. Trading never uses a turn. */
export function sell(state: ChibaState, id: CommodityId, quantity = 1): boolean {
  if (state.phase !== 'playing' || !validQuantity(quantity)) return false;
  if (quantity > state.inventory[id]) return false;
  state.cash += state.market.prices[id] * quantity;
  state.market.stock[id] += quantity;
  state.inventory[id] -= quantity;
  return true;
}

/** What your inventory would sell for at the current market's prices. */
export function liquidationValue(state: ChibaState): number {
  return COMMODITIES.reduce((sum, c) => sum + state.inventory[c.id] * state.market.prices[c.id], 0);
}

/** Your score: credits plus liquidation value, minus unpaid fines. */
export function netWorth(state: ChibaState): number {
  return state.cash + liquidationValue(state) - state.debt;
}

function commodityName(id: CommodityId): string {
  return COMMODITIES.find((c) => c.id === id)?.name ?? id;
}

/** Applies an event to the current market and your credits. */
export function applyEvent(state: ChibaState, event: MarketEvent): void {
  const here = DISTRICTS[state.district];
  if (event.kind === 'shortage') {
    state.market.prices[event.commodity] *= 2;
    state.market.stock[event.commodity] = Math.min(state.market.stock[event.commodity], 2);
    state.message = `Shortage: ${commodityName(event.commodity)} prices double in ${here}.`;
  } else if (event.kind === 'opportunity') {
    state.market.prices[event.commodity] = Math.max(
      1,
      Math.round(state.market.prices[event.commodity] * 0.4),
    );
    state.message = `Rare deal: ${commodityName(event.commodity)} at 40% in ${here}.`;
  } else if (event.kind === 'scrutiny') {
    const paid = Math.min(state.cash, event.fine);
    state.cash -= paid;
    state.debt += event.fine - paid;
    state.message =
      event.fine === 0
        ? `Corporate scrutiny in ${here}. You carry no contraband: no fine.`
        : `Corporate scrutiny: fined ${event.fine} for contraband` +
          (paid < event.fine ? `, ${event.fine - paid} owed as debt.` : '.');
  } else {
    state.message = `You arrive at ${here}. Quiet streets.`;
  }
  state.event = event;
}

/** Rolls the event for the market you just reached. Call after rolling the market. */
export function rollEvent(state: ChibaState): MarketEvent {
  const roll = nextRandom(state);
  const pick = COMMODITIES[Math.floor(nextRandom(state) * COMMODITIES.length)].id;
  if (roll < 0.15) return { kind: 'shortage', commodity: pick };
  if (roll < 0.25) return { kind: 'opportunity', commodity: pick };
  if (roll < 0.37) {
    const contraband = COMMODITIES.filter((c) => 'contraband' in c).reduce(
      (sum, c) => sum + state.inventory[c.id] * state.market.prices[c.id],
      0,
    );
    return { kind: 'scrutiny', fine: Math.round(contraband * FINE_RATE) };
  }
  return { kind: 'none' };
}

function advance(state: ChibaState): void {
  if (state.turn >= TURNS) {
    state.phase = 'over';
    state.message = `Round over. Net worth ${netWorth(state)}.`;
    return;
  }
  state.turn += 1;
  state.market = rollMarket(state);
  applyEvent(state, rollEvent(state));
}

/** Moves to another district, which uses a turn. Not allowed on the last turn. */
export function travel(state: ChibaState, district: number): boolean {
  if (state.phase !== 'playing' || district === state.district) return false;
  if (!Number.isInteger(district) || district < 0 || district >= DISTRICTS.length) return false;
  if (state.turn >= TURNS) {
    state.message = 'Last turn: sell up, then end the turn to cash out.';
    return false;
  }
  state.district = district;
  advance(state);
  return true;
}

/** Waits out the turn where you are. On the last turn this ends the round. */
export function endTurn(state: ChibaState): boolean {
  if (state.phase !== 'playing') return false;
  advance(state);
  return true;
}

// Layout, shared by drawing and by pointer hits.
const ROW_TOP = 128;
const ROW_HEIGHT = 30;
const BUTTON = { w: 56, h: 24 };
const BUY_X = 600;
const SELL_X = 670;
const DISTRICT_TOP = 330;
const DISTRICT_W = 148;
const END_TURN = { x: 640, y: 380, w: 144, h: 30 };

export type Action =
  | { kind: 'select'; index: number }
  | { kind: 'buy'; index: number }
  | { kind: 'sell'; index: number }
  | { kind: 'travel'; district: number }
  | { kind: 'end' };

export interface Button {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  action: Action;
}

export function buttons(): Button[] {
  const list: Button[] = [];
  COMMODITIES.forEach((_, index) => {
    const y = ROW_TOP + index * ROW_HEIGHT - 18;
    list.push({ x: BUY_X, y, ...BUTTON, label: 'BUY', action: { kind: 'buy', index } });
    list.push({ x: SELL_X, y, ...BUTTON, label: 'SELL', action: { kind: 'sell', index } });
    list.push({
      x: 16,
      y,
      w: BUY_X - 24,
      h: BUTTON.h,
      label: '',
      action: { kind: 'select', index },
    });
  });
  DISTRICTS.forEach((name, district) => {
    list.push({
      x: 16 + district * (DISTRICT_W + 8),
      y: DISTRICT_TOP,
      w: DISTRICT_W,
      h: 30,
      label: `${district + 1} ${name}`,
      action: { kind: 'travel', district },
    });
  });
  list.push({ ...END_TURN, label: 'E END TURN', action: { kind: 'end' } });
  return list;
}

export function buttonAt(x: number, y: number): Button | undefined {
  return buttons().find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
}

/** Runs one action. `all` buys the most you can, or sells everything you hold. */
export function perform(state: ChibaState, action: Action, selected: number, all = false): number {
  if (action.kind === 'select') return action.index;
  if (action.kind === 'buy' || action.kind === 'sell') {
    const id = COMMODITIES[action.index].id;
    if (action.kind === 'buy') buy(state, id, all ? Math.max(1, maxBuy(state, id)) : 1);
    else sell(state, id, all ? Math.max(1, state.inventory[id]) : 1);
    return action.index;
  }
  if (action.kind === 'travel') travel(state, action.district);
  else endTurn(state);
  return selected;
}

function draw(ctx: CanvasRenderingContext2D, state: ChibaState, selected: number) {
  const { colors } = theme;
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('title', 'bold');
  ctx.textAlign = 'left';
  ctx.fillText('CHIBA UNDERGROUND', 16, 40);
  ctx.font = canvasFont('body', 'bold');
  ctx.textAlign = 'right';
  ctx.fillText(`TURN ${state.turn}/${TURNS}  ${turnsLeft(state)} LEFT`, WIDTH - 16, 40);

  ctx.textAlign = 'left';
  ctx.font = canvasFont('body');
  const debt = state.debt > 0 ? `   DEBT ${state.debt}` : '';
  ctx.fillText(
    `@ ${DISTRICTS[state.district]}   CREDITS ${state.cash}   HOLD ${held(state)}/${CAPACITY}${debt}`,
    16,
    72,
  );

  ctx.fillStyle = colors.muted;
  ctx.font = canvasFont('small', 'bold');
  ctx.fillText('ITEM', 32, 102);
  ctx.textAlign = 'right';
  ctx.fillText('PRICE', 380, 102);
  ctx.fillText('STOCK', 470, 102);
  ctx.fillText('HELD', 560, 102);

  COMMODITIES.forEach((c, i) => {
    const y = ROW_TOP + i * ROW_HEIGHT;
    if (i === selected) {
      ctx.fillStyle = colors.surface;
      ctx.fillRect(16, y - 20, WIDTH - 32, ROW_HEIGHT - 2);
    }
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('body');
    ctx.textAlign = 'left';
    ctx.fillText(`${i === selected ? '>' : ' '} ${c.name}`, 20, y);
    ctx.textAlign = 'right';
    ctx.fillText(String(state.market.prices[c.id]), 380, y);
    ctx.fillText(String(state.market.stock[c.id]), 470, y);
    ctx.fillText(String(state.inventory[c.id]), 560, y);
  });

  ctx.fillStyle = colors.muted;
  ctx.font = canvasFont('small', 'bold');
  ctx.textAlign = 'left';
  ctx.fillText('TRAVEL (USES A TURN)', 16, DISTRICT_TOP - 10);

  for (const b of buttons()) {
    if (b.action.kind === 'select') continue;
    const current = b.action.kind === 'travel' && b.action.district === state.district;
    ctx.strokeStyle = current ? colors.text : colors.muted;
    ctx.lineWidth = current ? 2 : 1;
    ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.w, b.h);
    ctx.fillStyle = current ? colors.text : colors.muted;
    ctx.font = canvasFont('small', current ? 'bold' : 'normal');
    ctx.textAlign = 'center';
    ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 5);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('body');
  ctx.fillText(`> ${state.message}`, 16, 400);

  ctx.fillStyle = colors.muted;
  ctx.font = canvasFont('small');
  ctx.fillText(
    'Up/Down pick   B buy   S sell   Shift buys max / sells all   1-5 travel   E end turn',
    16,
    446,
  );
  ctx.fillText(
    'Or tap BUY, SELL, a district or END TURN. Score: credits + goods at local prices - debt.',
    16,
    470,
  );

  if (state.phase === 'over') {
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('title', 'bold');
    ctx.fillText(`NET WORTH ${netWorth(state)}`, WIDTH / 2, HEIGHT / 2 - 30);
    ctx.font = canvasFont('body');
    ctx.fillText(
      `Credits ${state.cash} + goods ${liquidationValue(state)} - debt ${state.debt}`,
      WIDTH / 2,
      HEIGHT / 2 + 10,
    );
    ctx.fillStyle = colors.muted;
    ctx.fillText('Press R or tap to play again', WIDTH / 2, HEIGHT / 2 + 50);
  }
}

export const chibaUnderground: CarnivalGame = {
  id: 'chiba-underground',
  name: 'Chiba Underground',
  description: 'Run black-market goods between districts for 20 turns. Highest net worth wins.',

  start(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;

    let state = createState(Date.now());
    let selected = 0;
    let scoreRecorded = false;

    const restart = () => {
      state = createState(Date.now());
      selected = 0;
      scoreRecorded = false;
    };
    const afterAction = () => {
      if (state.phase === 'over' && !scoreRecorded) {
        recordScore(chibaUnderground.id, netWorth(state));
        scoreRecorded = true;
      }
    };

    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (state.phase === 'over') {
        if (key === 'r') restart();
        return;
      }
      if (key === 'arrowup' || key === 'arrowdown') {
        const step = key === 'arrowup' ? -1 : 1;
        selected = (selected + step + COMMODITIES.length) % COMMODITIES.length;
      } else if (key === 'b') {
        perform(state, { kind: 'buy', index: selected }, selected, event.shiftKey);
      } else if (key === 's') {
        perform(state, { kind: 'sell', index: selected }, selected, event.shiftKey);
      } else if (key === 'e') {
        endTurn(state);
      } else if (/^[1-5]$/.test(key)) {
        travel(state, Number(key) - 1);
      } else if (key === 'r') {
        restart();
      } else {
        return;
      }
      event.preventDefault();
      afterAction();
    };

    const onDown = (event: PointerEvent) => {
      if (state.phase === 'over') {
        restart();
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
      const y = ((event.clientY - rect.top) / rect.height) * HEIGHT;
      const button = buttonAt(x, y);
      if (!button) return;
      selected = perform(state, button.action, selected, event.shiftKey);
      afterAction();
    };

    window.addEventListener('keydown', onKey);
    canvas.addEventListener('pointerdown', onDown);

    let frame = 0;
    const loop = () => {
      draw(ctx, state, selected);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey);
      canvas.removeEventListener('pointerdown', onDown);
    };
  },
};

export default chibaUnderground;
