import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

export const COLS = 64;
export const ROWS = 34;
const CELL = 12;
const GRID_X = (WIDTH - COLS * CELL) / 2;
const GRID_Y = 52;

export const LIVES = 3;
/** Percent of the matrix's interior to claim to clear a level. */
export const TARGET_PERCENT = 75;
/** Seconds the runner takes to move one cell. */
export const PLAYER_STEP = 0.06;
export const LEVEL_BONUS = 500;

/** What a cell of the matrix holds. */
export const UNCLAIMED = 0;
export const CLAIMED = 1;
export const TRACE = 2;
export type Cell = typeof UNCLAIMED | typeof CLAIMED | typeof TRACE;

export type Direction = 'up' | 'down' | 'left' | 'right';
const MOVES: Record<Direction, { dx: number; dy: number }> = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

export interface Point {
  x: number;
  y: number;
}

/** Hostile ICE: a point in cell units that bounces around unclaimed space. */
export interface Ice {
  x: number;
  y: number;
  /** Cells per second. */
  vx: number;
  vy: number;
}

export interface Capture {
  /** Cells claimed by the capture, the trace included. */
  area: number;
  points: number;
}

export interface IntrusionState {
  cols: number;
  rows: number;
  cells: Cell[];
  player: Point;
  /** Cells of the unfinished trace, in the order they were drawn. */
  trace: Point[];
  /** The safe cell the trace left from, where the runner goes back to when severed. */
  traceStart: Point | null;
  ice: Ice[];
  direction: Direction | null;
  moveTimer: number;
  level: number;
  lives: number;
  score: number;
  lastCapture: Capture | null;
  phase: 'playing' | 'over';
  /** Whether the finished round's score has been handed to the score board. */
  scoreTaken: boolean;
}

export interface StateOptions {
  cols?: number;
  rows?: number;
  level?: number;
  /** Replaces the level's ICE, for tests. */
  ice?: Ice[];
}

/** The level's ICE: one more each level up to five, each a little faster. */
export function spawnIce(level: number, cols = COLS, rows = ROWS): Ice[] {
  const count = Math.min(level + 1, 5);
  const speed = Math.min(8 + 2 * (level - 1), 16);
  return Array.from({ length: count }, (_, i) => {
    const angle = Math.PI / 5 + (i * Math.PI * 2) / count;
    return {
      x: cols * (0.3 + 0.4 * ((i * 0.37) % 1)),
      y: rows * (0.3 + 0.4 * ((i * 0.61) % 1)),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
    };
  });
}

/** A matrix whose one-cell border is the safe perimeter and the rest is unclaimed. */
function createCells(cols: number, rows: number): Cell[] {
  return Array.from({ length: cols * rows }, (_, i) => {
    const x = i % cols;
    const y = Math.floor(i / cols);
    return x === 0 || y === 0 || x === cols - 1 || y === rows - 1 ? CLAIMED : UNCLAIMED;
  });
}

export function createState(options: StateOptions = {}): IntrusionState {
  const cols = options.cols ?? COLS;
  const rows = options.rows ?? ROWS;
  const level = options.level ?? 1;
  return {
    cols,
    rows,
    cells: createCells(cols, rows),
    player: { x: Math.floor(cols / 2), y: rows - 1 },
    trace: [],
    traceStart: null,
    ice: options.ice ?? spawnIce(level, cols, rows),
    direction: null,
    moveTimer: 0,
    level,
    lives: LIVES,
    score: 0,
    lastCapture: null,
    phase: 'playing',
    scoreTaken: false,
  };
}

/** The cell at (x, y), or undefined off the matrix. */
export function cellAt(state: IntrusionState, x: number, y: number): Cell | undefined {
  if (x < 0 || y < 0 || x >= state.cols || y >= state.rows) return undefined;
  return state.cells[y * state.cols + x];
}

function setCell(state: IntrusionState, x: number, y: number, cell: Cell) {
  state.cells[y * state.cols + x] = cell;
}

/** A claimed cell touching unclaimed space (or a trace), so the runner may walk it. */
export function isSafeEdge(state: IntrusionState, x: number, y: number): boolean {
  if (cellAt(state, x, y) !== CLAIMED) return false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const neighbour = cellAt(state, x + dx, y + dy);
      if (neighbour === UNCLAIMED || neighbour === TRACE) return true;
    }
  }
  return false;
}

/** Percent of the interior (everything inside the starting border) that is claimed. */
export function claimedPercent(state: IntrusionState): number {
  const interior = (state.cols - 2) * (state.rows - 2);
  let claimed = 0;
  for (let y = 1; y < state.rows - 1; y++) {
    for (let x = 1; x < state.cols - 1; x++) {
      if (cellAt(state, x, y) === CLAIMED) claimed++;
    }
  }
  return (claimed / interior) * 100;
}

/**
 * Points for a capture: one per cell, plus an efficiency bonus of 10 for every
 * whole multiple of the trace length beyond the first. Both scale with the level.
 */
export function scoreForCapture(area: number, traceLength: number, level: number): number {
  const efficiency = Math.max(0, Math.floor(area / Math.max(traceLength, 1)) - 1);
  return level * (area + 10 * efficiency);
}

/**
 * Closes the trace: its cells become claimed, then every unclaimed region with
 * no ICE in it is claimed too. Only unclaimed cells flip, so nothing is counted
 * twice. Returns the number of cells claimed.
 */
export function closeTrace(state: IntrusionState): number {
  let area = 0;
  for (const cell of state.trace) {
    setCell(state, cell.x, cell.y, CLAIMED);
    area++;
  }

  // Flood the unclaimed space the ICE can reach; whatever it can't reach is captured.
  const reachable = new Uint8Array(state.cols * state.rows);
  const queue: number[] = [];
  for (const ice of state.ice) {
    const x = Math.floor(ice.x);
    const y = Math.floor(ice.y);
    const index = y * state.cols + x;
    if (cellAt(state, x, y) === UNCLAIMED && !reachable[index]) {
      reachable[index] = 1;
      queue.push(index);
    }
  }
  while (queue.length > 0) {
    const index = queue.pop()!;
    const x = index % state.cols;
    const y = Math.floor(index / state.cols);
    for (const { dx, dy } of Object.values(MOVES)) {
      const next = (y + dy) * state.cols + (x + dx);
      if (cellAt(state, x + dx, y + dy) === UNCLAIMED && !reachable[next]) {
        reachable[next] = 1;
        queue.push(next);
      }
    }
  }
  for (let i = 0; i < state.cells.length; i++) {
    if (state.cells[i] === UNCLAIMED && !reachable[i]) {
      state.cells[i] = CLAIMED;
      area++;
    }
  }

  state.trace = [];
  state.traceStart = null;
  return area;
}

/** Moves the runner back to the nearest safe edge if a capture buried it inside claimed space. */
function snapToEdge(state: IntrusionState) {
  if (isSafeEdge(state, state.player.x, state.player.y)) return;
  const seen = new Set<number>([state.player.y * state.cols + state.player.x]);
  const queue: Point[] = [{ ...state.player }];
  for (let i = 0; i < queue.length; i++) {
    const { x, y } = queue[i];
    if (isSafeEdge(state, x, y)) {
      state.player = { x, y };
      return;
    }
    for (const { dx, dy } of Object.values(MOVES)) {
      const key = (y + dy) * state.cols + (x + dx);
      if (cellAt(state, x + dx, y + dy) === CLAIMED && !seen.has(key)) {
        seen.add(key);
        queue.push({ x: x + dx, y: y + dy });
      }
    }
  }
}

function advanceLevel(state: IntrusionState) {
  state.score += LEVEL_BONUS * state.level;
  state.level += 1;
  state.cells = createCells(state.cols, state.rows);
  state.player = { x: Math.floor(state.cols / 2), y: state.rows - 1 };
  state.ice = spawnIce(state.level, state.cols, state.rows);
  state.direction = null;
}

/**
 * Moves the runner one cell. On safe ground it may walk the edges or step into
 * unclaimed space to start a trace. While tracing it may not cross or double
 * back over its own trace, and reaching claimed ground closes the trace.
 * Returns false when the move is blocked.
 */
export function movePlayer(state: IntrusionState, direction: Direction): boolean {
  if (state.phase !== 'playing') return false;
  const { dx, dy } = MOVES[direction];
  const x = state.player.x + dx;
  const y = state.player.y + dy;
  const target = cellAt(state, x, y);
  const tracing = state.trace.length > 0;

  if (target === undefined || target === TRACE) return false;
  if (target === CLAIMED) {
    if (!tracing) {
      if (!isSafeEdge(state, x, y)) return false;
      state.player = { x, y };
      return true;
    }
    const traceLength = state.trace.length;
    state.player = { x, y };
    const area = closeTrace(state);
    const points = scoreForCapture(area, traceLength, state.level);
    state.score += points;
    state.lastCapture = { area, points };
    if (claimedPercent(state) >= TARGET_PERCENT) advanceLevel(state);
    else snapToEdge(state);
    return true;
  }

  if (!tracing) state.traceStart = { ...state.player };
  setCell(state, x, y, TRACE);
  state.trace.push({ x, y });
  state.player = { x, y };
  return true;
}

/**
 * ICE severs the trace when it touches a trace cell or the runner out in unclaimed
 * space: where it is now, or any cell in `swept`, the cells it crossed on its way.
 */
export function iceHitsTrace(state: IntrusionState, swept: Point[] = []): boolean {
  if (state.trace.length === 0) return false;
  const hits = ({ x, y }: Point) =>
    cellAt(state, x, y) === TRACE || (x === state.player.x && y === state.player.y);
  return (
    swept.some(hits) ||
    state.ice.some((ice) => hits({ x: Math.floor(ice.x), y: Math.floor(ice.y) }))
  );
}

/** Loses a life: the trace is wiped and the runner goes back to where it left safe ground. */
export function loseLife(state: IntrusionState): void {
  for (const cell of state.trace) setCell(state, cell.x, cell.y, UNCLAIMED);
  if (state.traceStart) state.player = { ...state.traceStart };
  state.trace = [];
  state.traceStart = null;
  state.direction = null;
  state.lives -= 1;
  if (state.lives <= 0) {
    state.lives = 0;
    state.phase = 'over';
  }
}

/** The finished round's score, the first time it is asked for, then null. */
export function takeFinishedScore(state: IntrusionState): number | null {
  if (state.phase !== 'over' || state.scoreTaken) return null;
  state.scoreTaken = true;
  return state.score;
}

/** The cell numbers from `from` to `to`, both included, in either order. */
function cellsBetween(from: number, to: number): number[] {
  const cells: number[] = [];
  const stepBy = to >= from ? 1 : -1;
  for (let c = from; c !== to + stepBy; c += stepBy) cells.push(c);
  return cells;
}

/**
 * ICE moves through unclaimed space and traces, and bounces off claimed ground.
 * It moves along x, then along y, and returns every cell it crossed doing so,
 * so a fast or diagonal ICE can't slip across a trace between frames.
 */
export function moveIce(state: IntrusionState, dt: number): Point[] {
  const open = (x: number, y: number) => {
    const cell = cellAt(state, Math.floor(x), Math.floor(y));
    return cell === UNCLAIMED || cell === TRACE;
  };
  const swept: Point[] = [];
  for (const ice of state.ice) {
    const nx = ice.x + ice.vx * dt;
    if (open(nx, ice.y)) {
      const y = Math.floor(ice.y);
      for (const x of cellsBetween(Math.floor(ice.x), Math.floor(nx))) swept.push({ x, y });
      ice.x = nx;
    } else ice.vx = -ice.vx;
    const ny = ice.y + ice.vy * dt;
    if (open(ice.x, ny)) {
      const x = Math.floor(ice.x);
      for (const y of cellsBetween(Math.floor(ice.y), Math.floor(ny))) swept.push({ x, y });
      ice.y = ny;
    } else ice.vy = -ice.vy;
  }
  return swept;
}

/** Advances the game by `dt` seconds. */
export function step(state: IntrusionState, dt: number): void {
  if (state.phase !== 'playing') return;

  state.moveTimer += dt;
  while (state.moveTimer >= PLAYER_STEP) {
    state.moveTimer -= PLAYER_STEP;
    if (state.direction) movePlayer(state, state.direction);
    if (iceHitsTrace(state)) {
      loseLife(state);
      return;
    }
  }

  const swept = moveIce(state, dt);
  if (iceHitsTrace(state, swept)) loseLife(state);
}

/** Held direction keys, most recent last, so letting go of one falls back to the other. */
export interface HeldInput {
  keys: Direction[];
}

export function createInput(): HeldInput {
  return { keys: [] };
}

/** A key went down. A key-repeat is not a fresh press, so it never adds a direction. */
export function pressDirection(input: HeldInput, direction: Direction, repeat = false): void {
  if (repeat) return;
  input.keys = [...input.keys.filter((d) => d !== direction), direction];
}

export function releaseDirection(input: HeldInput, direction: Direction): void {
  input.keys = input.keys.filter((d) => d !== direction);
}

/**
 * Forgets every held key and stops the runner. Used when the window loses focus,
 * where a key can be let go without this page hearing it, so moving again takes a
 * fresh press.
 */
export function releaseAll(input: HeldInput, state: IntrusionState): void {
  input.keys = [];
  state.direction = null;
}

/** Points the runner the way of the most recently pressed key still held. */
export function applyInput(input: HeldInput, state: IntrusionState): void {
  state.direction = input.keys.at(-1) ?? null;
}

function cellX(x: number) {
  return GRID_X + x * CELL;
}

function cellY(y: number) {
  return GRID_Y + y * CELL;
}

function draw(ctx: CanvasRenderingContext2D, state: IntrusionState, time: number) {
  const { colors } = theme;

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Dangerous, unclaimed space: a dim wireframe grid.
  ctx.strokeStyle = colors.muted;
  ctx.globalAlpha = 0.15;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= state.cols; x++) {
    ctx.moveTo(cellX(x) + 0.5, cellY(0));
    ctx.lineTo(cellX(x) + 0.5, cellY(state.rows));
  }
  for (let y = 0; y <= state.rows; y++) {
    ctx.moveTo(cellX(0), cellY(y) + 0.5);
    ctx.lineTo(cellX(state.cols), cellY(y) + 0.5);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Captured space: solid, with a diagonal hatch.
  ctx.fillStyle = colors.surface;
  for (let y = 0; y < state.rows; y++) {
    for (let x = 0; x < state.cols; x++) {
      if (cellAt(state, x, y) === CLAIMED) ctx.fillRect(cellX(x), cellY(y), CELL, CELL);
    }
  }
  ctx.strokeStyle = colors.water;
  ctx.globalAlpha = 0.25;
  ctx.beginPath();
  for (let y = 0; y < state.rows; y++) {
    for (let x = 0; x < state.cols; x++) {
      if (cellAt(state, x, y) === CLAIMED && (x + y) % 2 === 0) {
        ctx.moveTo(cellX(x), cellY(y) + CELL);
        ctx.lineTo(cellX(x) + CELL, cellY(y));
      }
    }
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  // The safe perimeter: a bright line wherever claimed ground meets open space.
  ctx.strokeStyle = colors.water;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let y = 0; y < state.rows; y++) {
    for (let x = 0; x < state.cols; x++) {
      if (cellAt(state, x, y) !== CLAIMED) continue;
      const open = (dx: number, dy: number) => {
        const cell = cellAt(state, x + dx, y + dy);
        return cell === UNCLAIMED || cell === TRACE;
      };
      if (open(0, -1)) {
        ctx.moveTo(cellX(x), cellY(y));
        ctx.lineTo(cellX(x + 1), cellY(y));
      }
      if (open(0, 1)) {
        ctx.moveTo(cellX(x), cellY(y + 1));
        ctx.lineTo(cellX(x + 1), cellY(y + 1));
      }
      if (open(-1, 0)) {
        ctx.moveTo(cellX(x), cellY(y));
        ctx.lineTo(cellX(x), cellY(y + 1));
      }
      if (open(1, 0)) {
        ctx.moveTo(cellX(x + 1), cellY(y));
        ctx.lineTo(cellX(x + 1), cellY(y + 1));
      }
    }
  }
  ctx.stroke();

  // The unfinished trace.
  if (state.traceStart) {
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cellX(state.traceStart.x) + CELL / 2, cellY(state.traceStart.y) + CELL / 2);
    for (const cell of state.trace) {
      ctx.lineTo(cellX(cell.x) + CELL / 2, cellY(cell.y) + CELL / 2);
    }
    ctx.stroke();
  }

  // ICE: spinning wireframe triangles.
  ctx.strokeStyle = colors.danger;
  ctx.lineWidth = 2;
  for (const [i, ice] of state.ice.entries()) {
    const cx = GRID_X + ice.x * CELL;
    const cy = GRID_Y + ice.y * CELL;
    const spin = time / 300 + i;
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = spin + (k * Math.PI * 2) / 3;
      const px = cx + Math.cos(a) * CELL;
      const py = cy + Math.sin(a) * CELL;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, CELL * 0.35, 0, Math.PI * 2);
    ctx.stroke();
  }

  // The runner: a diamond.
  const px = cellX(state.player.x) + CELL / 2;
  const py = cellY(state.player.y) + CELL / 2;
  ctx.fillStyle = state.trace.length > 0 ? colors.accent : colors.text;
  ctx.beginPath();
  ctx.moveTo(px, py - CELL * 0.7);
  ctx.lineTo(px + CELL * 0.7, py);
  ctx.lineTo(px, py + CELL * 0.7);
  ctx.lineTo(px - CELL * 0.7, py);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('body', 'bold');
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(`Score ${state.score}`, 16, 26);
  ctx.textAlign = 'center';
  ctx.fillText(
    `Level ${state.level}  ·  Claimed ${Math.floor(claimedPercent(state))}% of ${TARGET_PERCENT}%`,
    WIDTH / 2,
    26,
  );
  ctx.textAlign = 'right';
  ctx.fillText(`Lives ${state.lives}`, WIDTH - 16, 26);

  ctx.fillStyle = colors.muted;
  ctx.font = canvasFont('small');
  ctx.textAlign = 'center';
  ctx.fillText(
    'Arrows or WASD to move. Leave the safe edge to trace, return to it to capture. Avoid the ICE.',
    WIDTH / 2,
    cellY(state.rows) + 18,
  );
  ctx.textBaseline = 'alphabetic';

  if (state.phase === 'over') {
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = colors.accent;
    ctx.font = canvasFont('title', 'bold');
    ctx.fillText(`Connection lost! You scored ${state.score}`, WIDTH / 2, HEIGHT / 2);
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('body');
    ctx.fillText('Press Enter or click to jack in again', WIDTH / 2, HEIGHT / 2 + 40);
  }
}

const KEYS: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
};

export const cyberspaceIntrusion: CarnivalGame = {
  id: 'cyberspace-intrusion',
  name: 'Cyberspace Intrusion',
  description:
    'Trace through a corporate data matrix to claim its territory before the ICE cuts you off.',

  start(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;

    let state = createState();
    let input = createInput();

    const restart = () => {
      state = createState();
      input = createInput();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (state.phase === 'over' && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        restart();
        return;
      }
      const direction = KEYS[event.key] ?? KEYS[event.key.toLowerCase()];
      if (!direction) return;
      event.preventDefault();
      pressDirection(input, direction, event.repeat);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const direction = KEYS[event.key] ?? KEYS[event.key.toLowerCase()];
      if (direction) releaseDirection(input, direction);
    };
    const onBlur = () => releaseAll(input, state);
    const onVisibility = () => {
      if (document.hidden) releaseAll(input, state);
    };
    const onDown = () => {
      if (state.phase === 'over') restart();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    canvas.addEventListener('pointerdown', onDown);

    let frame = 0;
    let last = performance.now();
    const loop = (time: number) => {
      // Cap the step so a background tab doesn't teleport everything.
      const dt = Math.min((time - last) / 1000, 0.05);
      last = time;
      applyInput(input, state);
      step(state, dt);
      const finished = takeFinishedScore(state);
      if (finished !== null) recordScore(cyberspaceIntrusion.id, finished);
      draw(ctx, state, time);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('pointerdown', onDown);
    };
  },
};

export default cyberspaceIntrusion;
