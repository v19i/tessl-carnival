import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

/** Connection bits: which edges of a tile carry a trace. */
export const N = 1;
export const E = 2;
export const S = 4;
export const W = 8;
const DIRECTIONS = [
  { bit: N, dx: 0, dy: -1, opposite: S },
  { bit: E, dx: 1, dy: 0, opposite: W },
  { bit: S, dx: 0, dy: 1, opposite: N },
  { bit: W, dx: -1, dy: 0, opposite: E },
] as const;

export type TileRole = 'source' | 'output' | 'trace';
export type TileShape = 'empty' | 'end' | 'straight' | 'corner' | 'tee' | 'cross';

export interface Tile {
  /** Connection bits as the tile sits now. */
  mask: number;
  role: TileRole;
  /** Source and output terminals are soldered in place and never rotate. */
  locked: boolean;
}

export interface Board {
  size: number;
  tiles: Tile[];
  source: number;
  outputs: number[];
  /** The mask every tile had before the scramble: one known solution. */
  solution: number[];
  /** Fewest rotations from the scrambled board to the known solution. */
  par: number;
}

export interface Difficulty {
  size: number;
  outputs: number;
  /** Seconds before the deck overheats. */
  heatLimit: number;
}

/** Each board is bigger, has more outputs or both, and gets a little more time. */
export const DIFFICULTIES: readonly Difficulty[] = [
  { size: 4, outputs: 1, heatLimit: 30 },
  { size: 5, outputs: 2, heatLimit: 40 },
  { size: 6, outputs: 2, heatLimit: 45 },
  { size: 6, outputs: 3, heatLimit: 50 },
  { size: 7, outputs: 3, heatLimit: 55 },
];
export const BOARDS_PER_ROUND = DIFFICULTIES.length;
export const REPAIRED_PAUSE = 1.5;

export const POINTS_PER_OUTPUT = 100;
export const POINTS_PER_SECOND_LEFT = 5;
export const EFFICIENCY_BONUS = 100;
export const POINTS_PER_EXTRA_MOVE = 10;

/** Difficulty for a 1-based board number; boards past the last stay at the hardest. */
export function difficultyFor(board: number): Difficulty {
  return DIFFICULTIES[Math.min(Math.max(board, 1), DIFFICULTIES.length) - 1];
}

/** A small seeded random number generator (mulberry32), so boards are reproducible. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Turns a mask a quarter turn clockwise, `turns` times. */
export function rotateMask(mask: number, turns = 1): number {
  let m = mask;
  for (let i = 0; i < ((turns % 4) + 4) % 4; i++) m = ((m << 1) | (m >> 3)) & 15;
  return m;
}

export function shapeOf(mask: number): TileShape {
  const count = DIRECTIONS.filter((d) => mask & d.bit).length;
  if (count === 0) return 'empty';
  if (count === 1) return 'end';
  if (count === 2) return mask === (N | S) || mask === (E | W) ? 'straight' : 'corner';
  return count === 3 ? 'tee' : 'cross';
}

/** Fewest clockwise quarter turns that take `from` to `to`, or -1 if none does. */
export function turnsBetween(from: number, to: number): number {
  for (let k = 0; k < 4; k++) if (rotateMask(from, k) === to) return k;
  return -1;
}

function neighbour(size: number, index: number, d: (typeof DIRECTIONS)[number]): number {
  const x = (index % size) + d.dx;
  const y = Math.floor(index / size) + d.dy;
  if (x < 0 || y < 0 || x >= size || y >= size) return -1;
  return y * size + x;
}

/** Indices of the tiles that carry power: joined to the source edge to edge. */
export function poweredTiles(board: Pick<Board, 'size' | 'tiles' | 'source'>): Set<number> {
  const powered = new Set([board.source]);
  const queue = [board.source];
  while (queue.length > 0) {
    const index = queue.shift()!;
    const mask = board.tiles[index].mask;
    for (const d of DIRECTIONS) {
      if (!(mask & d.bit)) continue;
      const next = neighbour(board.size, index, d);
      if (next < 0 || powered.has(next)) continue;
      if (board.tiles[next].mask & d.opposite) {
        powered.add(next);
        queue.push(next);
      }
    }
  }
  return powered;
}

export function isSolved(board: Board): boolean {
  const powered = poweredTiles(board);
  return board.outputs.every((o) => powered.has(o));
}

const DECOY_MASKS = [N, N | S, N | E, N | E | S];

/**
 * Builds a solvable board: grows a random tree of traces from the source,
 * keeps only the branches that reach the outputs, fills the other cells with
 * loose decoy tiles, then scrambles the rotatable tiles.
 */
export function generateBoard(difficulty: Difficulty, seed: number): Board {
  const { size, outputs: outputCount } = difficulty;
  const rng = createRng(seed);
  const pick = (n: number) => Math.floor(rng() * n);
  const cells = size * size;

  for (;;) {
    // Random depth-first spanning tree from the source.
    const source = pick(cells);
    const parent = new Array<number>(cells).fill(-1);
    const depth = new Array<number>(cells).fill(-1);
    const links = new Array<number>(cells).fill(0);
    depth[source] = 0;
    const stack = [source];
    while (stack.length > 0) {
      const current = stack[stack.length - 1];
      const open = DIRECTIONS.filter((d) => {
        const next = neighbour(size, current, d);
        return next >= 0 && depth[next] < 0;
      });
      if (open.length === 0) {
        stack.pop();
        continue;
      }
      const d = open[pick(open.length)];
      const next = neighbour(size, current, d);
      parent[next] = current;
      depth[next] = depth[current] + 1;
      links[current] |= d.bit;
      links[next] |= d.opposite;
      stack.push(next);
    }

    // The outputs are the leaves furthest from the source.
    const leaves = [];
    for (let i = 0; i < cells; i++) {
      if (i !== source && shapeOf(links[i]) === 'end') leaves.push(i);
    }
    if (leaves.length < outputCount) continue;
    leaves.sort((a, b) => depth[b] - depth[a] || a - b);
    const outputs = leaves.slice(0, outputCount);

    // Keep only the traces on the way from each output back to the source.
    const solution = new Array<number>(cells).fill(0);
    for (const output of outputs) {
      for (let i = output; parent[i] >= 0; i = parent[i]) {
        const p = parent[i];
        const d = DIRECTIONS.find((dir) => neighbour(size, p, dir) === i)!;
        solution[p] |= d.bit;
        solution[i] |= d.opposite;
      }
    }

    const tiles: Tile[] = [];
    for (let i = 0; i < cells; i++) {
      if (i === source) tiles.push({ mask: solution[i], role: 'source', locked: true });
      else if (outputs.includes(i)) tiles.push({ mask: solution[i], role: 'output', locked: true });
      else {
        if (solution[i] === 0) solution[i] = rotateMask(DECOY_MASKS[pick(4)], pick(4));
        tiles.push({ mask: solution[i], role: 'trace', locked: false });
      }
    }

    const board: Board = { size, tiles, source, outputs, solution, par: 0 };
    // Scramble until the board starts broken; a tree no scramble can break is redrawn.
    let broken = false;
    for (let attempt = 0; attempt < 20 && !broken; attempt++) {
      for (const tile of tiles) if (!tile.locked) tile.mask = rotateMask(tile.mask, pick(4));
      broken = !isSolved(board);
    }
    if (!broken) continue;
    board.par = tiles.reduce((sum, t, i) => sum + turnsBetween(t.mask, solution[i]), 0);
    return board;
  }
}

export interface BoardResult {
  board: number;
  circuit: number;
  time: number;
  efficiency: number;
  total: number;
}

/** What a repaired board is worth. */
export function scoreBoard(
  outputs: number,
  secondsLeft: number,
  moves: number,
  par: number,
): Omit<BoardResult, 'board'> {
  const circuit = POINTS_PER_OUTPUT * outputs;
  const time = POINTS_PER_SECOND_LEFT * Math.ceil(Math.max(secondsLeft, 0));
  const extra = Math.max(moves - par, 0);
  const efficiency = Math.max(EFFICIENCY_BONUS - POINTS_PER_EXTRA_MOVE * extra, 0);
  return { circuit, time, efficiency, total: circuit + time + efficiency };
}

export interface DeckRepairState {
  seed: number;
  /** 1-based number of the board on screen. */
  board: number;
  difficulty: Difficulty;
  grid: Board;
  heat: number;
  moves: number;
  score: number;
  completed: number;
  results: BoardResult[];
  /** Seconds left of the "repaired" pause before the next board. */
  pause: number;
  phase: 'playing' | 'repaired' | 'over';
  outcome: 'meltdown' | 'restored' | null;
  /** Whether the final score has been handed to the score board. */
  recorded: boolean;
}

function boardSeed(seed: number, board: number): number {
  return (seed + board * 0x9e3779b1) >>> 0;
}

export function createState(seed = 1): DeckRepairState {
  const difficulty = difficultyFor(1);
  return {
    seed,
    board: 1,
    difficulty,
    grid: generateBoard(difficulty, boardSeed(seed, 1)),
    heat: 0,
    moves: 0,
    score: 0,
    completed: 0,
    results: [],
    pause: 0,
    phase: 'playing',
    outcome: null,
    recorded: false,
  };
}

/** Rotates a tile a quarter turn clockwise. Returns false if nothing turned. */
export function rotateTile(state: DeckRepairState, index: number): boolean {
  if (state.phase !== 'playing') return false;
  const tile = state.grid.tiles[index];
  if (!tile || tile.locked) return false;
  tile.mask = rotateMask(tile.mask);
  state.moves += 1;
  if (isSolved(state.grid)) {
    const result = {
      board: state.board,
      ...scoreBoard(
        state.grid.outputs.length,
        state.difficulty.heatLimit - state.heat,
        state.moves,
        state.grid.par,
      ),
    };
    state.results.push(result);
    state.score += result.total;
    state.completed += 1;
    state.phase = 'repaired';
    state.pause = REPAIRED_PAUSE;
  }
  return true;
}

function nextBoard(state: DeckRepairState): void {
  state.board += 1;
  state.difficulty = difficultyFor(state.board);
  state.grid = generateBoard(state.difficulty, boardSeed(state.seed, state.board));
  state.heat = 0;
  state.moves = 0;
  state.phase = 'playing';
}

/** Advances the game by `dt` seconds. */
export function step(state: DeckRepairState, dt: number): void {
  if (state.phase === 'playing') {
    state.heat = Math.min(state.heat + dt, state.difficulty.heatLimit);
    if (state.heat >= state.difficulty.heatLimit) {
      state.phase = 'over';
      state.outcome = 'meltdown';
    }
  } else if (state.phase === 'repaired') {
    state.pause -= dt;
    if (state.pause > 0) return;
    if (state.board >= BOARDS_PER_ROUND) {
      state.phase = 'over';
      state.outcome = 'restored';
    } else {
      nextBoard(state);
    }
  }
}

/** The round's final score the first time it is asked for after the round ends, else null. */
export function takeFinalScore(state: DeckRepairState): number | null {
  if (state.phase !== 'over' || state.recorded) return null;
  state.recorded = true;
  return state.score;
}

const BOARD_BOX = { x: 30, y: 30, size: 440 };
const PANEL_X = 510;

export function tileSize(state: DeckRepairState): number {
  return Math.floor(BOARD_BOX.size / state.grid.size);
}

/** The tile under a canvas point, or -1. */
export function tileAt(state: DeckRepairState, x: number, y: number): number {
  const s = tileSize(state);
  const col = Math.floor((x - BOARD_BOX.x) / s);
  const row = Math.floor((y - BOARD_BOX.y) / s);
  const n = state.grid.size;
  if (x < BOARD_BOX.x || y < BOARD_BOX.y || col >= n || row >= n) return -1;
  return row * n + col;
}

function drawTile(
  ctx: CanvasRenderingContext2D,
  tile: Tile,
  x: number,
  y: number,
  s: number,
  powered: boolean,
  selected: boolean,
) {
  const { colors } = theme;
  const cx = x + s / 2;
  const cy = y + s / 2;

  ctx.fillStyle = colors.surface;
  ctx.fillRect(x + 2, y + 2, s - 4, s - 4);
  if (tile.locked) {
    // Soldered terminals get a double frame.
    ctx.strokeStyle = colors.muted;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 5, y + 5, s - 10, s - 10);
  }

  // Traces: powered ones are thick with a bright core and dots of current,
  // dead ones are thin and dashed, so the difference never rests on colour.
  ctx.lineCap = 'round';
  for (const d of DIRECTIONS) {
    if (!(tile.mask & d.bit)) continue;
    const ex = cx + (d.dx * s) / 2;
    const ey = cy + (d.dy * s) / 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(ex, ey);
    if (powered) {
      ctx.setLineDash([]);
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = s * 0.22;
      ctx.stroke();
      ctx.strokeStyle = colors.text;
      ctx.lineWidth = s * 0.06;
      ctx.stroke();
    } else {
      ctx.setLineDash([s * 0.08, s * 0.08]);
      ctx.strokeStyle = colors.muted;
      ctx.lineWidth = s * 0.1;
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  if (tile.role === 'source') {
    ctx.fillStyle = colors.accent;
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.26, 0, Math.PI * 2);
    ctx.fill();
    // Lightning bolt.
    ctx.fillStyle = colors.background;
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.04, cy - s * 0.18);
    ctx.lineTo(cx - s * 0.1, cy + s * 0.03);
    ctx.lineTo(cx, cy + s * 0.03);
    ctx.lineTo(cx - s * 0.04, cy + s * 0.18);
    ctx.lineTo(cx + s * 0.1, cy - s * 0.03);
    ctx.lineTo(cx, cy - s * 0.03);
    ctx.closePath();
    ctx.fill();
  } else if (tile.role === 'output') {
    ctx.fillStyle = powered ? colors.accent : colors.background;
    ctx.strokeStyle = colors.text;
    ctx.lineWidth = 2;
    ctx.fillRect(cx - s * 0.22, cy - s * 0.22, s * 0.44, s * 0.44);
    ctx.strokeRect(cx - s * 0.22, cy - s * 0.22, s * 0.44, s * 0.44);
    ctx.strokeStyle = powered ? colors.background : colors.text;
    ctx.lineWidth = s * 0.06;
    ctx.beginPath();
    if (powered) {
      // A tick once it has power.
      ctx.moveTo(cx - s * 0.12, cy);
      ctx.lineTo(cx - s * 0.03, cy + s * 0.1);
      ctx.lineTo(cx + s * 0.13, cy - s * 0.1);
    } else {
      // An empty socket until then.
      ctx.moveTo(cx - s * 0.1, cy);
      ctx.lineTo(cx + s * 0.1, cy);
    }
    ctx.stroke();
  } else if (powered && tile.mask) {
    ctx.fillStyle = colors.text;
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.07, 0, Math.PI * 2);
    ctx.fill();
  }

  if (selected) {
    ctx.strokeStyle = colors.text;
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(x + 1, y + 1, s - 2, s - 2);
    ctx.setLineDash([]);
  }
}

function draw(ctx: CanvasRenderingContext2D, state: DeckRepairState, cursor: number) {
  const { colors } = theme;
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const n = state.grid.size;
  const s = tileSize(state);
  const powered = poweredTiles(state.grid);
  for (let i = 0; i < n * n; i++) {
    const x = BOARD_BOX.x + (i % n) * s;
    const y = BOARD_BOX.y + Math.floor(i / n) * s;
    drawTile(ctx, state.grid.tiles[i], x, y, s, powered.has(i), i === cursor);
  }

  // Side panel.
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.accent;
  ctx.font = canvasFont('title', 'bold');
  ctx.fillText('Deck Repair', PANEL_X, 60);
  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('body', 'bold');
  ctx.fillText(`Board ${state.board}/${BOARDS_PER_ROUND}`, PANEL_X, 100);
  ctx.fillText(`Score ${state.score}`, PANEL_X, 128);
  const lit = state.grid.outputs.filter((o) => powered.has(o)).length;
  ctx.font = canvasFont('body');
  ctx.fillText(`Outputs ${lit}/${state.grid.outputs.length}`, PANEL_X, 156);
  ctx.fillText(`Moves ${state.moves} (par ${state.grid.par})`, PANEL_X, 184);

  // Heat meter.
  const limit = state.difficulty.heatLimit;
  const meterW = 260;
  ctx.fillStyle = colors.surface;
  ctx.fillRect(PANEL_X, 204, meterW, 22);
  ctx.fillStyle = colors.danger;
  ctx.fillRect(PANEL_X, 204, (meterW * state.heat) / limit, 22);
  ctx.strokeStyle = colors.text;
  ctx.lineWidth = 2;
  ctx.strokeRect(PANEL_X, 204, meterW, 22);
  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('small', 'bold');
  ctx.fillText(`Heat ${Math.ceil(limit - state.heat)}s to meltdown`, PANEL_X, 246);

  ctx.font = canvasFont('small');
  ctx.fillStyle = colors.muted;
  const help = [
    'Click a tile to turn it clockwise.',
    'Arrow keys pick a tile, Space turns it.',
    'Bolt: power source. Box: output.',
    'Thick solid trace: powered.',
    'Thin dashed trace: no power.',
    'Power every output before the heat',
    'meter fills.',
  ];
  help.forEach((line, i) => ctx.fillText(line, PANEL_X, 290 + i * 22));

  if (state.phase === 'repaired') {
    ctx.textAlign = 'center';
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = 0.75;
    ctx.fillRect(BOARD_BOX.x, HEIGHT / 2 - 40, BOARD_BOX.size, 70);
    ctx.globalAlpha = 1;
    ctx.fillStyle = colors.accent;
    ctx.font = canvasFont('title', 'bold');
    const last = state.results[state.results.length - 1];
    ctx.fillText(`Circuit restored +${last.total}`, BOARD_BOX.x + BOARD_BOX.size / 2, HEIGHT / 2);
  }

  if (state.phase === 'over') {
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = state.outcome === 'meltdown' ? colors.danger : colors.accent;
    ctx.font = canvasFont('title', 'bold');
    const headline =
      state.outcome === 'meltdown' ? 'Meltdown! The deck overheated' : 'Deck fully repaired!';
    ctx.fillText(headline, WIDTH / 2, HEIGHT / 2 - 30);
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('body');
    ctx.fillText(
      `${state.completed} circuits restored. You scored ${state.score}`,
      WIDTH / 2,
      HEIGHT / 2 + 10,
    );
    ctx.fillText('Click or press Space to play again', WIDTH / 2, HEIGHT / 2 + 45);
  }
}

const INTERACTIVE_TAGS = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);

/**
 * Whether a key event came from a control that handles its own keys, such as the
 * host page's Back link, so the game's shortcuts leave it alone.
 */
export function isInteractiveTarget(
  target: { tagName?: string; isContentEditable?: boolean } | null,
): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  return typeof target.tagName === 'string' && INTERACTIVE_TAGS.has(target.tagName.toUpperCase());
}

export const cyberspaceDeckRepair: CarnivalGame = {
  id: 'cyberspace-deck-repair',
  name: 'Cyberspace Deck Repair',
  description: 'Rotate circuit tiles to route power to every output before the deck overheats.',

  start(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;

    const newSeed = () => Math.floor(Math.random() * 2 ** 32);
    let state = createState(newSeed());
    let cursor = -1;

    const restart = () => {
      state = createState(newSeed());
      cursor = -1;
    };

    const onDown = (event: PointerEvent) => {
      if (state.phase === 'over') return restart();
      const rect = canvas.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
      const y = ((event.clientY - rect.top) / rect.height) * HEIGHT;
      const index = tileAt(state, x, y);
      if (index >= 0) {
        cursor = index;
        rotateTile(state, index);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (isInteractiveTarget(event.target as HTMLElement | null)) return;
      const n = state.grid.size;
      const moves: Record<string, [number, number]> = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      };
      if (event.key in moves) {
        event.preventDefault();
        if (cursor < 0 || cursor >= n * n) cursor = state.grid.source;
        const [dx, dy] = moves[event.key];
        const x = Math.min(Math.max((cursor % n) + dx, 0), n - 1);
        const y = Math.min(Math.max(Math.floor(cursor / n) + dy, 0), n - 1);
        cursor = y * n + x;
      } else if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (state.phase === 'over') restart();
        else if (cursor >= 0) rotateTile(state, cursor);
      }
    };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);

    let frame = 0;
    let last = performance.now();
    const loop = (time: number) => {
      // Cap the step so a background tab doesn't overheat the deck at once.
      const dt = Math.min((time - last) / 1000, 0.05);
      last = time;
      const boardBefore = state.board;
      step(state, dt);
      if (state.board !== boardBefore) cursor = -1;
      const finalScore = takeFinalScore(state);
      if (finalScore !== null) recordScore(cyberspaceDeckRepair.id, finalScore);
      draw(ctx, state, cursor);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  },
};

export default cyberspaceDeckRepair;
