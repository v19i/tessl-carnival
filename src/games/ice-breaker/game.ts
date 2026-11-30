import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

export const COLS = 7;
export const ROWS = 5;
export const MAX_TRACE = 32;
export const START_DECRYPTS = 2;

/** Trace every move adds. */
export const MOVE_TRACE = 1;
/** Extra trace for cracking a security barrier, on top of the move. */
export const ICE_TRACE = 2;
/** Extra trace a trap adds the first time you step on it. */
export const TRAP_TRACE = 4;
/** Trace a proxy node takes off the meter. */
export const PROXY_RELIEF = 4;

export const ESCAPE_BONUS = 100;
export const CORE_POINTS = 50;
export const DATA_POINTS = 25;
export const TRACE_POINTS = 5;
export const DECRYPT_POINTS = 10;

/** How many of each kind of node a network gets, besides entry, exit and core. */
const CONTENTS = { ice: 6, trap: 4, key: 2, proxy: 1, data: 3 } as const;
/** Chance of an extra link beyond the spanning tree, so there is more than one way round. */
const EXTRA_LINK_CHANCE = 0.3;
const GENERATION_ATTEMPTS = 50;

export type NodeKind =
  'empty' | 'entry' | 'exit' | 'core' | 'ice' | 'trap' | 'key' | 'proxy' | 'data';

export interface NetNode {
  col: number;
  row: number;
  kind: NodeKind;
}

export interface Network {
  nodes: NetNode[];
  /** Each node's linked neighbours, by index. Links only join grid neighbours. */
  links: number[][];
  entry: number;
  exit: number;
  core: number;
}

export interface IceBreakerState {
  network: Network;
  at: number;
  trace: number;
  decrypts: number;
  data: number;
  hasCore: boolean;
  /** ICE cracked, traps sprung, and keys, proxies and data already taken. */
  cleared: boolean[];
  /** Nodes whose contents you can see. */
  revealed: boolean[];
  moves: number;
  phase: 'playing' | 'escaped' | 'caught';
  score: number;
  /** What the last action did, shown to the player. */
  message: string;
}

export type MoveResult = 'moved' | 'locked' | 'no-link' | 'over';

export const indexOf = (col: number, row: number) => row * COLS + col;

function randomInt(random: () => number, n: number): number {
  return Math.min(n - 1, Math.floor(random() * n));
}

function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(random, i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function gridNeighbours(index: number): number[] {
  const col = index % COLS;
  const row = Math.floor(index / COLS);
  const result: number[] = [];
  if (col > 0) result.push(index - 1);
  if (col < COLS - 1) result.push(index + 1);
  if (row > 0) result.push(index - COLS);
  if (row < ROWS - 1) result.push(index + COLS);
  return result;
}

function link(links: number[][], a: number, b: number) {
  if (links[a].includes(b)) return;
  links[a].push(b);
  links[b].push(a);
}

/** One network, with no promise yet that it can be beaten. */
function roughNetwork(random: () => number): Network {
  const count = COLS * ROWS;
  const links: number[][] = Array.from({ length: count }, () => []);

  // A random spanning tree joins every node, then extra links add loops.
  const seen = new Array<boolean>(count).fill(false);
  const stack = [randomInt(random, count)];
  seen[stack[0]] = true;
  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const unseen = gridNeighbours(current).filter((n) => !seen[n]);
    if (unseen.length === 0) {
      stack.pop();
      continue;
    }
    const next = unseen[randomInt(random, unseen.length)];
    link(links, current, next);
    seen[next] = true;
    stack.push(next);
  }
  for (let i = 0; i < count; i++) {
    for (const n of gridNeighbours(i)) {
      if (n > i && random() < EXTRA_LINK_CHANCE) link(links, i, n);
    }
  }

  const entryRow = randomInt(random, ROWS);
  const exitRows = Array.from({ length: ROWS }, (_, r) => r).filter(
    (r) => Math.abs(r - entryRow) >= 2,
  );
  const entry = indexOf(0, entryRow);
  const exit = indexOf(0, exitRows[randomInt(random, exitRows.length)]);
  const core = indexOf(COLS - 1, randomInt(random, ROWS));

  const nodes: NetNode[] = Array.from({ length: count }, (_, i) => ({
    col: i % COLS,
    row: Math.floor(i / COLS),
    kind: 'empty' as NodeKind,
  }));
  nodes[entry].kind = 'entry';
  nodes[exit].kind = 'exit';
  nodes[core].kind = 'core';

  const free = shuffle(
    nodes.map((_, i) => i).filter((i) => nodes[i].kind === 'empty'),
    random,
  );
  for (const [kind, amount] of Object.entries(CONTENTS) as [NodeKind, number][]) {
    for (let k = 0; k < amount; k++) {
      const spot = free.pop();
      if (spot !== undefined) nodes[spot].kind = kind;
    }
  }

  for (const neighbours of links) neighbours.sort((a, b) => a - b);
  return { nodes, links, entry, exit, core };
}

/** The trace a move into a node costs at most, before any of it is cleared. */
function worstEnterCost(kind: NodeKind): number {
  if (kind === 'ice') return MOVE_TRACE + ICE_TRACE;
  if (kind === 'trap') return MOVE_TRACE + TRAP_TRACE;
  return MOVE_TRACE;
}

/**
 * The cheapest route from the entry to the core and on to the exit, as the
 * nodes to move to in order, or null if there is none.
 *
 * It plans for the worst: every ICE costs a decrypt and every trap springs each
 * time the route enters it, and keys and proxies are never counted. The real
 * game only ever costs less, so the route always works when played.
 */
export function findRoute(network: Network, decrypts = START_DECRYPTS): number[] | null {
  const states = network.nodes.length * (decrypts + 1) * 2;
  const key = (node: number, d: number, core: number) => (node * (decrypts + 1) + d) * 2 + core;
  const cost = new Array<number>(states).fill(Infinity);
  const prev = new Array<number>(states).fill(-1);
  const done = new Array<boolean>(states).fill(false);
  const start = key(network.entry, decrypts, 0);
  cost[start] = 0;

  for (;;) {
    let best = -1;
    for (let s = 0; s < states; s++) {
      if (!done[s] && cost[s] < Infinity && (best === -1 || cost[s] < cost[best])) best = s;
    }
    if (best === -1) return null;
    done[best] = true;

    const core = best % 2;
    const d = Math.floor(best / 2) % (decrypts + 1);
    const node = Math.floor(best / 2 / (decrypts + 1));
    if (node === network.exit && core === 1) {
      const route: number[] = [];
      for (let s = best; s !== start; s = prev[s]) {
        route.unshift(Math.floor(s / 2 / (decrypts + 1)));
      }
      return route;
    }

    for (const next of network.links[node]) {
      const kind = network.nodes[next].kind;
      if (kind === 'ice' && d === 0) continue;
      const total = cost[best] + worstEnterCost(kind);
      if (total >= MAX_TRACE) continue;
      const s = key(next, kind === 'ice' ? d - 1 : d, next === network.core ? 1 : core);
      if (total < cost[s]) {
        cost[s] = total;
        prev[s] = best;
      }
    }
  }
}

/**
 * The nodes of a direct corridor from the entry along its row to the right
 * edge, down or up that edge past the core to the exit's row, and back along
 * that row to the exit. It is at most 6 + 4 + 4 + 6 = 20 moves.
 */
function corridor(network: Network): number[] {
  const row = (i: number) => Math.floor(i / COLS);
  const path = [network.entry];
  const step = (col: number, r: number) => {
    const node = indexOf(col, r);
    if (path[path.length - 1] !== node) path.push(node);
  };
  const entryRow = row(network.entry);
  const coreRow = row(network.core);
  const exitRow = row(network.exit);
  const edge = COLS - 1;
  for (let col = 1; col <= edge; col++) step(col, entryRow);
  const towards = (from: number, to: number) => {
    const dir = Math.sign(to - from);
    for (let r = from + dir; dir !== 0 && r !== to + dir; r += dir) step(edge, r);
  };
  towards(entryRow, coreRow);
  towards(coreRow, exitRow);
  for (let col = edge - 1; col >= 0; col--) step(col, exitRow);
  return path;
}

/**
 * A network that can be beaten with the starting decrypts and trace. If every
 * random attempt falls short, the last one gets a direct corridor from the
 * entry past the core to the exit, linked and cleared of ICE and traps, which
 * always fits the trace budget.
 */
export function generateNetwork(random: () => number = Math.random): Network {
  let network = roughNetwork(random);
  for (let attempt = 1; attempt < GENERATION_ATTEMPTS; attempt++) {
    if (findRoute(network)) return network;
    network = roughNetwork(random);
  }
  if (findRoute(network)) return network;

  const path = corridor(network);
  path.forEach((node, i) => {
    if (i > 0) link(network.links, path[i - 1], node);
    const kind = network.nodes[node].kind;
    if (kind === 'ice' || kind === 'trap') network.nodes[node].kind = 'empty';
  });
  for (const neighbours of network.links) neighbours.sort((a, b) => a - b);
  if (!findRoute(network)) throw new Error('The fallback corridor does not fit the trace budget.');
  return network;
}

function reveal(state: IceBreakerState, node: number) {
  state.revealed[node] = true;
  for (const n of state.network.links[node]) state.revealed[n] = true;
}

export function createState(random: () => number = Math.random): IceBreakerState {
  const network = generateNetwork(random);
  const count = network.nodes.length;
  const state: IceBreakerState = {
    network,
    at: network.entry,
    trace: 0,
    decrypts: START_DECRYPTS,
    data: 0,
    hasCore: false,
    cleared: new Array<boolean>(count).fill(false),
    revealed: new Array<boolean>(count).fill(false),
    moves: 0,
    phase: 'playing',
    score: 0,
    message: 'Jacked in. Grab the core and get out.',
  };
  // You know where the job and the way out are, but not what lies between.
  state.revealed[network.core] = true;
  state.revealed[network.exit] = true;
  reveal(state, network.entry);
  return state;
}

/** The score for a finished round: nothing if you were caught. */
export function finalScore(state: IceBreakerState): number {
  if (state.phase !== 'escaped') return 0;
  return (
    ESCAPE_BONUS +
    CORE_POINTS +
    state.data * DATA_POINTS +
    (MAX_TRACE - state.trace) * TRACE_POINTS +
    state.decrypts * DECRYPT_POINTS
  );
}

/** Whether a node still has an effect when you enter it. */
export function isLive(state: IceBreakerState, node: number): boolean {
  const kind = state.network.nodes[node].kind;
  return !state.cleared[node] && kind !== 'empty' && kind !== 'entry' && kind !== 'exit';
}

/** Moves along a link to a neighbouring node. Every move adds trace. */
export function move(state: IceBreakerState, to: number): MoveResult {
  if (state.phase !== 'playing') return 'over';
  if (!state.network.links[state.at].includes(to)) return 'no-link';

  const kind = state.network.nodes[to].kind;
  const live = isLive(state, to);
  if (kind === 'ice' && live && state.decrypts === 0) {
    state.message = 'ICE blocks the way, and you have no decrypts left.';
    return 'locked';
  }

  state.at = to;
  state.moves += 1;
  state.trace += MOVE_TRACE;
  state.message = '';

  if (live) {
    state.cleared[to] = true;
    switch (kind) {
      case 'ice':
        state.decrypts -= 1;
        state.trace += ICE_TRACE;
        state.message = `Cracked the ICE: 1 decrypt used, +${ICE_TRACE} trace.`;
        break;
      case 'trap':
        state.trace += TRAP_TRACE;
        state.message = `Trap! +${TRAP_TRACE} trace.`;
        break;
      case 'key':
        state.decrypts += 1;
        state.message = 'Found a decrypt key: +1 decrypt.';
        break;
      case 'proxy':
        state.trace = Math.max(0, state.trace - PROXY_RELIEF);
        state.message = `Bounced through a proxy: -${PROXY_RELIEF} trace.`;
        break;
      case 'data':
        state.data += 1;
        state.message = `Grabbed a data cache: +${DATA_POINTS} if you escape.`;
        break;
      case 'core':
        state.hasCore = true;
        state.message = 'Core payload secured. Now reach the exit.';
        break;
    }
  }
  reveal(state, to);

  if (state.trace >= MAX_TRACE) {
    state.trace = MAX_TRACE;
    state.phase = 'caught';
    state.message = 'Trace complete. You were caught.';
  } else if (to === state.network.exit && state.hasCore) {
    state.phase = 'escaped';
    state.message = 'Jacked out with the payload!';
  } else if (to === state.network.exit && !state.message) {
    state.message = 'The exit is here, but you need the core first.';
  }
  state.score = finalScore(state);
  return 'moved';
}

/** The linked neighbour one step in a grid direction, or -1 if there is no link. */
export function neighbourInDirection(state: IceBreakerState, dx: number, dy: number): number {
  const node = state.network.nodes[state.at];
  const col = node.col + dx;
  const row = node.row + dy;
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return -1;
  const target = indexOf(col, row);
  return state.network.links[state.at].includes(target) ? target : -1;
}

// Drawing: everything below touches the canvas.

const GRID = { left: 110, top: 105, dx: 96, dy: 62 } as const;
const NODE_RADIUS = 20;

const nodeX = (node: NetNode) => GRID.left + node.col * GRID.dx;
const nodeY = (node: NetNode) => GRID.top + node.row * GRID.dy;

/** The node under a canvas point, or -1. */
function nodeAt(state: IceBreakerState, x: number, y: number): number {
  return state.network.nodes.findIndex(
    (node) => Math.hypot(x - nodeX(node), y - nodeY(node)) <= NODE_RADIUS + 8,
  );
}

const LABELS: Record<NodeKind, string> = {
  empty: '',
  entry: 'IN',
  exit: 'OUT',
  core: 'CORE',
  ice: 'ICE',
  trap: '!',
  key: 'K',
  proxy: 'P',
  data: '$',
};

function nodeColours(kind: NodeKind) {
  const { colors } = theme;
  switch (kind) {
    case 'ice':
    case 'trap':
      return { fill: colors.danger, text: colors.background };
    case 'key':
    case 'proxy':
      return { fill: colors.water, text: colors.background };
    case 'data':
    case 'core':
      return { fill: colors.accent, text: colors.background };
    case 'exit':
      return { fill: colors.stripeB, text: colors.background };
    default:
      return { fill: colors.surface, text: colors.text };
  }
}

function draw(ctx: CanvasRenderingContext2D, state: IceBreakerState, time: number) {
  const { colors } = theme;
  const { network } = state;

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Header: trace meter, decrypts and loot.
  ctx.textBaseline = 'middle';
  ctx.font = canvasFont('body', 'bold');
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.text;
  ctx.fillText('TRACE', 20, 28);
  const bar = { x: 90, y: 18, w: 260, h: 20 };
  ctx.fillStyle = colors.surface;
  ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
  ctx.fillStyle = state.trace / MAX_TRACE >= 0.75 ? colors.danger : colors.accent;
  ctx.fillRect(bar.x, bar.y, (bar.w * state.trace) / MAX_TRACE, bar.h);
  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('small', 'bold');
  ctx.fillText(`${state.trace}/${MAX_TRACE}`, bar.x + bar.w + 10, 28);
  ctx.font = canvasFont('body', 'bold');
  ctx.textAlign = 'right';
  ctx.fillText(
    `Decrypts ${state.decrypts}   Data ${state.data}   Core ${state.hasCore ? 'yes' : 'no'}`,
    WIDTH - 20,
    28,
  );

  ctx.textAlign = 'center';
  ctx.font = canvasFont('small');
  ctx.fillStyle = colors.muted;
  ctx.fillText(state.message, WIDTH / 2, 62);

  // Links, brighter once both ends are known.
  ctx.lineWidth = 3;
  network.links.forEach((neighbours, a) => {
    for (const b of neighbours) {
      if (b < a) continue;
      ctx.strokeStyle = state.revealed[a] && state.revealed[b] ? colors.muted : colors.surface;
      ctx.beginPath();
      ctx.moveTo(nodeX(network.nodes[a]), nodeY(network.nodes[a]));
      ctx.lineTo(nodeX(network.nodes[b]), nodeY(network.nodes[b]));
      ctx.stroke();
    }
  });

  network.nodes.forEach((node, i) => {
    const x = nodeX(node);
    const y = nodeY(node);
    const reachable = state.phase === 'playing' && network.links[state.at].includes(i);
    ctx.beginPath();
    ctx.arc(x, y, NODE_RADIUS, 0, Math.PI * 2);
    if (!state.revealed[i]) {
      // Unexplored: an outline with a question mark.
      ctx.fillStyle = colors.background;
      ctx.fill();
      ctx.strokeStyle = colors.surface;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = colors.muted;
      ctx.font = canvasFont('small');
      ctx.fillText('?', x, y + 1);
      return;
    }
    const kind =
      isLive(state, i) || node.kind === 'entry' || node.kind === 'exit' ? node.kind : 'empty';
    const { fill, text } = nodeColours(kind);
    ctx.fillStyle = fill;
    ctx.fill();
    if (reachable) {
      ctx.strokeStyle = colors.text;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.fillStyle = text;
    ctx.font = canvasFont('small', 'bold');
    ctx.fillText(LABELS[kind], x, y + 1);
  });

  // You, as a pulsing ring.
  const here = network.nodes[state.at];
  ctx.strokeStyle = colors.accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(nodeX(here), nodeY(here), NODE_RADIUS + 6 + Math.sin(time / 200) * 2, 0, Math.PI * 2);
  ctx.stroke();

  // Legend and controls.
  const legend: [NodeKind | 'unknown', string][] = [
    ['unknown', 'unexplored'],
    ['ice', 'ICE: 1 decrypt'],
    ['trap', `trap: +${TRAP_TRACE}`],
    ['key', 'key: +1 decrypt'],
    ['proxy', `proxy: -${PROXY_RELIEF}`],
    ['data', `data: +${DATA_POINTS}`],
  ];
  ctx.font = canvasFont('small');
  legend.forEach(([kind, label], i) => {
    const x = 30 + i * 128;
    const y = 418;
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    if (kind === 'unknown') {
      ctx.strokeStyle = colors.surface;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = nodeColours(kind).fill;
      ctx.fill();
    }
    ctx.fillStyle = colors.muted;
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 14, y + 1);
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = colors.text;
  ctx.fillText(
    'Arrow keys or WASD, or click/tap a linked node, to move. Every move adds 1 trace.',
    WIDTH / 2,
    452,
  );
  ctx.fillText(
    `Take the CORE to OUT before trace hits ${MAX_TRACE}. Cracking ICE adds ${ICE_TRACE} more. R restarts.`,
    WIDTH / 2,
    476,
  );

  if (state.phase !== 'playing') {
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 1;
    ctx.fillStyle = state.phase === 'escaped' ? colors.accent : colors.danger;
    ctx.font = canvasFont('title', 'bold');
    ctx.fillText(
      state.phase === 'escaped'
        ? `Escaped! You scored ${state.score}`
        : 'Traced and caught. Score 0',
      WIDTH / 2,
      HEIGHT / 2 - 30,
    );
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('body');
    if (state.phase === 'escaped') {
      ctx.fillText(
        `Data ${state.data}, trace ${state.trace}/${MAX_TRACE}, decrypts left ${state.decrypts}, ${state.moves} moves`,
        WIDTH / 2,
        HEIGHT / 2 + 10,
      );
    }
    ctx.fillText('Click, tap or press R to play again', WIDTH / 2, HEIGHT / 2 + 45);
  }
}

const KEY_DIRECTIONS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  a: [-1, 0],
  d: [1, 0],
  w: [0, -1],
  s: [0, 1],
};

export const iceBreaker: CarnivalGame = {
  id: 'ice-breaker',
  name: 'ICE Breaker',
  description:
    'Hack through a corporate network, grab the core and jack out before the trace finds you.',

  start(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;

    let state = createState();
    let scoreRecorded = false;

    const restart = () => {
      state = createState();
      scoreRecorded = false;
    };
    const act = (to: number) => {
      move(state, to);
      if (state.phase !== 'playing' && !scoreRecorded) {
        recordScore(iceBreaker.id, state.score);
        scoreRecorded = true;
      }
    };

    const onDown = (event: PointerEvent) => {
      if (state.phase !== 'playing') {
        restart();
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
      const y = ((event.clientY - rect.top) / rect.height) * HEIGHT;
      const node = nodeAt(state, x, y);
      if (node !== -1) act(node);
    };
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (key === 'r' || (state.phase !== 'playing' && key === 'Enter')) {
        restart();
        event.preventDefault();
        return;
      }
      const direction = KEY_DIRECTIONS[key];
      if (!direction) return;
      event.preventDefault();
      const node = neighbourInDirection(state, ...direction);
      if (node === -1) state.message = 'No link that way.';
      else act(node);
    };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);

    let frame = 0;
    const loop = (time: number) => {
      draw(ctx, state, time);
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

export default iceBreaker;
