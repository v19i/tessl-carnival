import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

export const LANES = 5;
export const MAX_INTEGRITY = 3;
export const PACKET_POINTS = 10;
export const ICE_BREAK_POINTS = 25;
export const MAX_MULTIPLIER = 8;
/** Seconds an icebreaker program stays active. */
export const ICEBREAKER_TIME = 5;
/** Seconds between levels. */
export const LEVEL_TIME = 15;
export const MAX_LEVEL = 10;
/** Seconds after a round ends before a key or tap starts the next one. */
export const RESTART_DELAY = 0.6;
/** The fewest seconds between two rows reaching you, at the highest level. */
export const MIN_ROW_GAP = 0.45;
/** How far a row starts down the tunnel: 1 is the far end, 0 is you. */
const SPAWN_Z = 1;
/** How many lanes you can be expected to move between one row and the next. */
const REACH = 1;

export type Cell = 'empty' | 'ice' | 'packet' | 'breaker';

export interface Row {
  cells: Cell[];
  /** Distance down the tunnel: 1 is the far end, 0 is where you are. */
  z: number;
}

export interface JackInState {
  rows: Row[];
  lane: number;
  integrity: number;
  score: number;
  /** Consecutive collections since the last collision. */
  streak: number;
  /** Seconds of icebreaker left; 0 when none is running. */
  icebreaker: number;
  /** Seconds since the round started. */
  time: number;
  /** Total distance travelled, for the tunnel's scrolling rings. */
  distance: number;
  /** Distance travelled since the newest row spawned. */
  sinceSpawn: number;
  /** When the round ended, in seconds since it started. */
  endedAt: number;
  phase: 'playing' | 'over';
  /** Whether this round's score is on the score board yet. */
  recorded: boolean;
  /** The last row spawned, before any of its cells were collected or broken. */
  lastPattern: Cell[];
  random: () => number;
}

export function createState(random: () => number = Math.random): JackInState {
  return {
    rows: [],
    lane: Math.floor(LANES / 2),
    integrity: MAX_INTEGRITY,
    score: 0,
    streak: 0,
    icebreaker: 0,
    time: 0,
    distance: 0,
    sinceSpawn: Infinity,
    endedAt: 0,
    phase: 'playing',
    recorded: false,
    lastPattern: Array<Cell>(LANES).fill('empty'),
    random,
  };
}

/** Level 1 at the start, one more every LEVEL_TIME seconds, up to MAX_LEVEL. */
export function levelAt(time: number): number {
  return Math.min(MAX_LEVEL, 1 + Math.floor(time / LEVEL_TIME));
}

/** How fast rows come at you, in tunnel lengths per second. */
export function speedFor(level: number): number {
  return 0.5 + 0.07 * (level - 1);
}

/**
 * The distance between two rows. Rows bunch up as the level rises, but stay
 * at least MIN_ROW_GAP seconds apart even if the next level starts while
 * they're on their way.
 */
export function rowSpacingFor(level: number): number {
  const fastest = speedFor(Math.min(MAX_LEVEL, level + 1));
  return Math.max(MIN_ROW_GAP * fastest, 0.5 - 0.025 * (level - 1));
}

/** The most security constructs one row can hold at this level. */
export function maxIceFor(level: number): number {
  return Math.min(LANES - 1, 1 + Math.floor(level / 3));
}

/** The multiplier for the next collection: one more for each in a row, up to MAX_MULTIPLIER. */
export function multiplierFor(streak: number): number {
  return Math.min(MAX_MULTIPLIER, streak + 1);
}

const isSafe = (cell: Cell) => cell !== 'ice';

/**
 * Whether every lane that was safe in the previous row has a safe lane within
 * REACH lanes in the next, so no pattern can trap you.
 */
export function leavesSafeLane(previous: readonly Cell[], next: readonly Cell[]): boolean {
  if (!next.some(isSafe)) return false;
  return previous.every((cell, lane) => {
    if (!isSafe(cell)) return true;
    for (let other = lane - REACH; other <= lane + REACH; other++) {
      if (other >= 0 && other < LANES && isSafe(next[other])) return true;
    }
    return false;
  });
}

/** Builds the next row of the tunnel, never one you can't get through. */
export function generateRow(
  previous: readonly Cell[],
  level: number,
  random: () => number,
): Cell[] {
  const cells = Array<Cell>(LANES).fill('empty');

  const iceCount = 1 + Math.floor(random() * maxIceFor(level));
  for (let i = 0; i < iceCount; i++) {
    const lane = Math.floor(random() * LANES);
    cells[lane] = 'ice';
    // Take the construct back out if it would close off every way through.
    if (!leavesSafeLane(previous, cells)) cells[lane] = 'empty';
  }

  const open = cells.flatMap((cell, lane) => (cell === 'empty' ? [lane] : []));
  for (const lane of open) {
    if (random() < 0.3) cells[lane] = 'packet';
  }
  if (random() < 0.08) {
    cells[open[Math.floor(random() * open.length)]] = 'breaker';
  }
  return cells;
}

/** Moves one lane left (-1) or right (1). Returns false if nothing moved. */
export function move(state: JackInState, direction: -1 | 1): boolean {
  if (state.phase !== 'playing') return false;
  const lane = Math.max(0, Math.min(LANES - 1, state.lane + direction));
  if (lane === state.lane) return false;
  state.lane = lane;
  return true;
}

/** What happens when a row reaches you, in the lane you're in. */
export function resolveCell(state: JackInState, cell: Cell): void {
  if (cell === 'packet') {
    state.score += PACKET_POINTS * multiplierFor(state.streak);
    state.streak += 1;
  } else if (cell === 'breaker') {
    state.icebreaker = ICEBREAKER_TIME;
  } else if (cell === 'ice') {
    if (state.icebreaker > 0) {
      state.score += ICE_BREAK_POINTS;
    } else {
      state.integrity = Math.max(0, state.integrity - 1);
      state.streak = 0;
      if (state.integrity === 0) {
        state.phase = 'over';
        state.endedAt = state.time;
      }
    }
  }
}

/**
 * The longest stretch `step` simulates at once. Rows stay at least
 * MIN_ROW_GAP seconds apart, so at most one spawns in a stretch this short.
 */
export const MAX_STEP = 0.05;

/**
 * Advances the game by `dt` seconds. A long `dt` runs as equal stretches of at
 * most MAX_STEP, so it plays out the same as many short steps.
 */
export function step(state: JackInState, dt: number): void {
  const count = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-9));
  for (let i = 0; i < count; i++) advance(state, dt / count);
}

/** Runs the icebreaker down, dropping the rounding left over from many short steps. */
function drainIcebreaker(state: JackInState, seconds: number): void {
  const left = state.icebreaker - seconds;
  state.icebreaker = left > 1e-9 ? left : 0;
}

function advance(state: JackInState, dt: number): void {
  state.time += dt;
  if (state.phase !== 'playing') return;

  const level = levelAt(state.time);
  const speed = speedFor(level);
  const travel = speed * dt;
  state.distance += travel;
  state.sinceSpawn += travel;

  // Resolve the rows that reach you in the order they arrive, running the
  // icebreaker down only as far as each one.
  const arriving = state.rows
    .filter((row) => row.z > 0 && row.z <= travel)
    .sort((a, b) => a.z - b.z);
  let elapsed = 0;
  for (const row of arriving) {
    const at = row.z / speed;
    drainIcebreaker(state, at - elapsed);
    elapsed = at;
    const cell = row.cells[state.lane];
    resolveCell(state, cell);
    if (cell !== 'empty') row.cells[state.lane] = 'empty';
    if (state.integrity === 0) break;
  }
  drainIcebreaker(state, dt - elapsed);
  for (const row of state.rows) row.z -= travel;
  if (state.phase !== 'playing') return;
  state.rows = state.rows.filter((row) => row.z > -0.1);

  const spacing = rowSpacingFor(level);
  if (state.sinceSpawn >= spacing) {
    // Carry the distance past the spawn point, so rows stay evenly spaced.
    const overshoot = Number.isFinite(state.sinceSpawn) ? state.sinceSpawn - spacing : 0;
    const cells = generateRow(state.lastPattern, level, state.random);
    state.lastPattern = [...cells];
    state.rows.push({ cells, z: SPAWN_Z - overshoot });
    state.sinceSpawn = overshoot;
  }
}

export function canRestart(state: JackInState): boolean {
  return state.phase === 'over' && state.time - state.endedAt >= RESTART_DELAY;
}

/** Records the final score once, the first time it's called after the round ends. */
export function finishRound(
  state: JackInState,
  record: (gameId: string, score: number) => void,
): void {
  if (state.phase !== 'over' || state.recorded) return;
  record(jackIn.id, state.score);
  state.recorded = true;
}

// Drawing: a wireframe tunnel with its vanishing point above the middle.
const VANISH = { x: WIDTH / 2, y: HEIGHT * 0.4 };
const DEPTH = 8;
const HALF_WIDTH = WIDTH * 0.5;
const FLOOR = HEIGHT * 0.52;
const CEILING = HEIGHT * 0.4;
const LANE_WIDTH = (HALF_WIDTH * 2) / LANES;

const scaleAt = (z: number) => 1 / (1 + z * DEPTH);

function project(x: number, y: number, z: number) {
  const s = scaleAt(z);
  return { x: VANISH.x + x * s, y: VANISH.y + y * s, s };
}

const laneCenter = (lane: number) => (lane - (LANES - 1) / 2) * LANE_WIDTH;

function drawTunnel(ctx: CanvasRenderingContext2D, state: JackInState) {
  const { colors } = theme;
  ctx.lineWidth = 1;
  ctx.strokeStyle = colors.surface;

  // Rings slide towards you as you travel.
  const ringGap = 0.125;
  const offset = state.distance % ringGap;
  for (let z = SPAWN_Z - offset; z > -ringGap; z -= ringGap) {
    const a = project(-HALF_WIDTH, -CEILING, z);
    const b = project(HALF_WIDTH, FLOOR, z);
    ctx.globalAlpha = Math.min(1, 1.2 - z);
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }
  ctx.globalAlpha = 1;

  // Lane lines on the floor, running to the vanishing point.
  ctx.strokeStyle = colors.muted;
  for (let i = 0; i <= LANES; i++) {
    const x = -HALF_WIDTH + i * LANE_WIDTH;
    const near = project(x, FLOOR, -0.1);
    const far = project(x, FLOOR, SPAWN_Z);
    ctx.globalAlpha = i === 0 || i === LANES ? 0.8 : 0.35;
    ctx.beginPath();
    ctx.moveTo(near.x, near.y);
    ctx.lineTo(far.x, far.y);
    ctx.stroke();
  }
  // Ceiling corners.
  for (const x of [-HALF_WIDTH, HALF_WIDTH]) {
    const near = project(x, -CEILING, -0.1);
    const far = project(x, -CEILING, SPAWN_Z);
    ctx.beginPath();
    ctx.moveTo(near.x, near.y);
    ctx.lineTo(far.x, far.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawCell(ctx: CanvasRenderingContext2D, cell: Cell, lane: number, z: number, t: number) {
  const { colors } = theme;
  const base = project(laneCenter(lane), FLOOR, z);
  const size = LANE_WIDTH * 0.32 * base.s;
  ctx.globalAlpha = Math.min(1, (SPAWN_Z + 0.1 - z) * 3);
  ctx.lineWidth = Math.max(1, 3 * base.s);

  if (cell === 'ice') {
    // A security construct: a wireframe block with a cross through it.
    const top = base.y - size * 2.2;
    ctx.strokeStyle = colors.danger;
    ctx.strokeRect(base.x - size, top, size * 2, size * 2.2);
    ctx.beginPath();
    ctx.moveTo(base.x - size, top);
    ctx.lineTo(base.x + size, base.y);
    ctx.moveTo(base.x + size, top);
    ctx.lineTo(base.x - size, base.y);
    ctx.stroke();
  } else if (cell === 'packet') {
    // A data packet: a spinning diamond.
    const cy = base.y - size * 1.3;
    const w = size * 0.7 * Math.abs(Math.cos(t * 3 + lane));
    ctx.strokeStyle = colors.accent;
    ctx.beginPath();
    ctx.moveTo(base.x, cy - size);
    ctx.lineTo(base.x + w + 1, cy);
    ctx.lineTo(base.x, cy + size);
    ctx.lineTo(base.x - w - 1, cy);
    ctx.closePath();
    ctx.stroke();
  } else if (cell === 'breaker') {
    // An icebreaker: a pulsing ring with a key through it.
    const cy = base.y - size * 1.3;
    const r = size * (0.8 + 0.15 * Math.sin(t * 8));
    ctx.strokeStyle = colors.water;
    ctx.beginPath();
    ctx.arc(base.x, cy, r, 0, Math.PI * 2);
    ctx.moveTo(base.x - r * 1.4, cy);
    ctx.lineTo(base.x + r * 1.4, cy);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function draw(ctx: CanvasRenderingContext2D, state: JackInState, shownLane: number) {
  const { colors } = theme;

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  drawTunnel(ctx, state);

  // Far rows first, so nearer ones draw over them.
  const rows = [...state.rows].sort((a, b) => b.z - a.z);
  for (const row of rows) {
    row.cells.forEach((cell, lane) => drawCell(ctx, cell, lane, row.z, state.time));
  }

  // You: a vector ship on the floor of the tunnel.
  const ship = project(laneCenter(shownLane), FLOOR, 0);
  const size = LANE_WIDTH * 0.3;
  ctx.lineWidth = 3;
  ctx.strokeStyle = state.icebreaker > 0 ? colors.water : colors.text;
  ctx.beginPath();
  ctx.moveTo(ship.x, ship.y - size * 0.9);
  ctx.lineTo(ship.x + size, ship.y);
  ctx.lineTo(ship.x, ship.y - size * 0.3);
  ctx.lineTo(ship.x - size, ship.y);
  ctx.closePath();
  ctx.stroke();

  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('body', 'bold');
  ctx.textAlign = 'left';
  ctx.fillText(`Score ${state.score}`, 16, 30);
  ctx.fillStyle = colors.accent;
  ctx.fillText(`x${multiplierFor(state.streak)}`, 16, 56);
  ctx.textAlign = 'right';
  ctx.fillStyle = colors.danger;
  ctx.fillText(`Integrity ${state.integrity}/${MAX_INTEGRITY}`, WIDTH - 16, 30);
  ctx.fillStyle = colors.muted;
  ctx.font = canvasFont('small');
  ctx.fillText(`Level ${levelAt(state.time)}`, WIDTH - 16, 54);
  if (state.icebreaker > 0) {
    ctx.textAlign = 'center';
    ctx.fillStyle = colors.water;
    ctx.font = canvasFont('body', 'bold');
    ctx.fillText(`ICEBREAKER ${state.icebreaker.toFixed(1)}s`, WIDTH / 2, 30);
  }

  if (state.phase === 'over') {
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = colors.danger;
    ctx.font = canvasFont('title', 'bold');
    ctx.fillText('FLATLINED', WIDTH / 2, HEIGHT / 2 - 20);
    ctx.fillStyle = colors.accent;
    ctx.font = canvasFont('body', 'bold');
    ctx.fillText(`You scored ${state.score}`, WIDTH / 2, HEIGHT / 2 + 16);
    if (canRestart(state)) {
      ctx.fillStyle = colors.text;
      ctx.font = canvasFont('body');
      ctx.fillText('Press Space or tap to jack in again', WIDTH / 2, HEIGHT / 2 + 50);
    }
  }
}

const LEFT_KEYS = ['ArrowLeft', 'a', 'A'];
const RIGHT_KEYS = ['ArrowRight', 'd', 'D'];
const RESTART_KEYS = [' ', 'Enter'];

export const jackIn: CarnivalGame = {
  id: 'jack-in',
  name: 'Jack In',
  description:
    'Ride the data tunnel: dodge the ICE, grab the packets and keep your neural integrity.',

  start(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;

    let state = createState();
    let shownLane = state.lane;

    const restart = () => {
      if (!canRestart(state)) return;
      state = createState();
      shownLane = state.lane;
    };

    const onKey = (event: KeyboardEvent) => {
      if (LEFT_KEYS.includes(event.key)) move(state, -1);
      else if (RIGHT_KEYS.includes(event.key)) move(state, 1);
      else if (RESTART_KEYS.includes(event.key)) restart();
      else return;
      // Keep the arrows and space from scrolling the page.
      event.preventDefault();
    };
    const onPointer = (event: PointerEvent) => {
      if (state.phase === 'over') {
        restart();
        return;
      }
      const rect = canvas.getBoundingClientRect();
      move(state, event.clientX - rect.left < rect.width / 2 ? -1 : 1);
    };
    window.addEventListener('keydown', onKey);
    canvas.addEventListener('pointerdown', onPointer);

    let frame = 0;
    let last = performance.now();
    const loop = (time: number) => {
      // Cap the step so a background tab doesn't skip rows past you.
      const dt = Math.min((time - last) / 1000, MAX_STEP);
      last = time;
      step(state, dt);
      finishRound(state, recordScore);
      // Slide the ship between lanes rather than jumping.
      shownLane += (state.lane - shownLane) * Math.min(1, dt * 20);
      draw(ctx, state, shownLane);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey);
      canvas.removeEventListener('pointerdown', onPointer);
    };
  },
};

export default jackIn;
