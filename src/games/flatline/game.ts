import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

/** The six fragments. Each has its own outline and number, so colour is never the only cue. */
export const SHAPES = ['circle', 'triangle', 'square', 'diamond', 'cross', 'star'] as const;
export type Shape = (typeof SHAPES)[number];

export const START_LIVES = 3;
export const START_LENGTH = 3;
/** Interference fragments start showing from this round. */
export const INTERFERENCE_FROM_ROUND = 3;
export const MAX_INTERFERENCE = 3;
/** Rounds needed to reconstruct the whole memory (100%). */
export const RECONSTRUCTION_ROUNDS = 10;
/** Seconds each fragment is on screen, then the gap before the next. */
export const SHOW_TIME = 0.8;
export const GAP_TIME = 0.25;
export const FEEDBACK_TIME = 0.9;

export interface Fragment {
  shape: Shape;
  /** Interference: shown during playback, but not part of the sequence. */
  interference: boolean;
}

export interface FlatlineState {
  /** Seed of the random generator; the same seed plays the same run. */
  rng: number;
  round: number;
  /** What the player has to reproduce, in order. */
  sequence: Shape[];
  /** What playback shows: the sequence with interference mixed in. */
  playback: Fragment[];
  /** Index of the fragment playback is on. */
  shown: number;
  timer: number;
  inputIndex: number;
  lives: number;
  score: number;
  streak: number;
  bestStreak: number;
  sequencesCompleted: number;
  correctInputs: number;
  totalInputs: number;
  phase: 'showing' | 'input' | 'success' | 'error' | 'over';
  /** Set once the finished run's score is on the score board. */
  scoreRecorded: boolean;
}

/** Mulberry32: a small seeded generator. Advances `state.rng` and returns [0, 1). */
export function nextRandom(state: { rng: number }): number {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randomShape(state: { rng: number }): Shape {
  return SHAPES[Math.floor(nextRandom(state) * SHAPES.length)];
}

export function sequenceLength(round: number): number {
  return START_LENGTH + round - 1;
}

export function interferenceCount(round: number): number {
  if (round < INTERFERENCE_FROM_ROUND) return 0;
  return Math.min(MAX_INTERFERENCE, Math.floor((round - INTERFERENCE_FROM_ROUND) / 2) + 1);
}

/** Points for a completed sequence: 10 per fragment, plus 5 for each sequence already in the streak. */
export function scoreForSequence(length: number, streak: number): number {
  return 10 * length + 5 * streak;
}

/** Share of inputs that were right, from 0 to 1. A run with no inputs yet is 1. */
export function accuracy(state: FlatlineState): number {
  return state.totalInputs === 0 ? 1 : state.correctInputs / state.totalInputs;
}

/** How much of the memory is rebuilt, from 0 to 1. */
export function reconstruction(state: FlatlineState): number {
  return Math.min(1, state.sequencesCompleted / RECONSTRUCTION_ROUNDS);
}

/** Builds a fresh sequence and playback for `state.round` and starts showing it. */
export function buildRound(state: FlatlineState): void {
  const sequence: Shape[] = [];
  while (sequence.length < sequenceLength(state.round)) {
    const shape = randomShape(state);
    // No fragment twice in a row, so each step of playback is visibly new.
    if (shape !== sequence[sequence.length - 1]) sequence.push(shape);
  }
  const playback: Fragment[] = sequence.map((shape) => ({ shape, interference: false }));
  for (let i = 0; i < interferenceCount(state.round); i++) {
    // Never first, so playback always opens on a real fragment.
    const at = 1 + Math.floor(nextRandom(state) * playback.length);
    playback.splice(at, 0, { shape: randomShape(state), interference: true });
  }
  state.sequence = sequence;
  state.playback = playback;
  state.shown = 0;
  state.timer = 0;
  state.inputIndex = 0;
  state.phase = 'showing';
}

export function createState(seed = 1): FlatlineState {
  const state: FlatlineState = {
    rng: seed >>> 0,
    round: 1,
    sequence: [],
    playback: [],
    shown: 0,
    timer: 0,
    inputIndex: 0,
    lives: START_LIVES,
    score: 0,
    streak: 0,
    bestStreak: 0,
    sequencesCompleted: 0,
    correctInputs: 0,
    totalInputs: 0,
    phase: 'showing',
    scoreRecorded: false,
  };
  buildRound(state);
  return state;
}

export type PressResult = 'ignored' | 'correct' | 'complete' | 'wrong';

/** The player enters one fragment. Only counts while the game is waiting for input. */
export function press(state: FlatlineState, shape: Shape): PressResult {
  if (state.phase !== 'input') return 'ignored';
  state.totalInputs += 1;
  if (shape !== state.sequence[state.inputIndex]) {
    state.lives -= 1;
    state.streak = 0;
    state.timer = 0;
    state.phase = state.lives === 0 ? 'over' : 'error';
    return 'wrong';
  }
  state.correctInputs += 1;
  state.inputIndex += 1;
  if (state.inputIndex < state.sequence.length) return 'correct';
  state.score += scoreForSequence(state.sequence.length, state.streak);
  state.streak += 1;
  state.bestStreak = Math.max(state.bestStreak, state.streak);
  state.sequencesCompleted += 1;
  state.timer = 0;
  state.phase = 'success';
  return 'complete';
}

/** Advances playback and feedback by `dt` seconds. */
export function step(state: FlatlineState, dt: number): void {
  if (state.phase === 'over' || state.phase === 'input') return;
  state.timer += dt;
  if (state.phase === 'showing') {
    while (state.timer >= SHOW_TIME + GAP_TIME && state.phase === 'showing') {
      state.timer -= SHOW_TIME + GAP_TIME;
      state.shown += 1;
      if (state.shown >= state.playback.length) {
        state.timer = 0;
        state.phase = 'input';
      }
    }
    return;
  }
  if (state.timer < FEEDBACK_TIME) return;
  // A success moves on a round; an error replays the same round with a new sequence.
  if (state.phase === 'success') state.round += 1;
  buildRound(state);
}

/** Records the score once the run is over, and only once. Returns true when it recorded. */
export function reportScore(state: FlatlineState, record: (score: number) => void): boolean {
  if (state.phase !== 'over' || state.scoreRecorded) return false;
  record(state.score);
  state.scoreRecorded = true;
  return true;
}

/**
 * The player enters one fragment, and the run's score is recorded at once if that input ended it.
 * Recording here, not on the next frame, means a restart or teardown straight after cannot lose it.
 */
export function enter(
  state: FlatlineState,
  shape: Shape,
  record: (score: number) => void,
): PressResult {
  const result = press(state, shape);
  reportScore(state, record);
  return result;
}

/** The fragment on screen right now, or undefined between fragments. */
export function visibleFragment(state: FlatlineState): Fragment | undefined {
  if (state.phase !== 'showing' || state.timer >= SHOW_TIME) return undefined;
  return state.playback[state.shown];
}

const PAD = { y: 400, size: 88, gap: 16 };
const PAD_LEFT = (WIDTH - SHAPES.length * PAD.size - (SHAPES.length - 1) * PAD.gap) / 2;

/** Where the input pad for each shape sits on the canvas. */
export function padRect(index: number) {
  return { x: PAD_LEFT + index * (PAD.size + PAD.gap), y: PAD.y, size: PAD.size };
}

/** The shape whose input pad is under a canvas point, if any. */
export function padAt(x: number, y: number): Shape | undefined {
  const index = SHAPES.findIndex((_, i) => {
    const r = padRect(i);
    return x >= r.x && x <= r.x + r.size && y >= r.y && y <= r.y + r.size;
  });
  return index === -1 ? undefined : SHAPES[index];
}

/** The shape for a key: 1 to 6. */
export function shapeForKey(key: string): Shape | undefined {
  const n = Number(key);
  return Number.isInteger(n) && n >= 1 && n <= SHAPES.length ? SHAPES[n - 1] : undefined;
}

const SHAPE_COLORS: Record<Shape, string> = {
  circle: theme.colors.water,
  triangle: theme.colors.accent,
  square: theme.colors.stripeA,
  diamond: theme.colors.text,
  cross: theme.colors.danger,
  star: theme.colors.muted,
};

function shapePath(ctx: CanvasRenderingContext2D, shape: Shape, x: number, y: number, r: number) {
  ctx.beginPath();
  switch (shape) {
    case 'circle':
      ctx.arc(x, y, r, 0, Math.PI * 2);
      break;
    case 'triangle':
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r * 0.95, y + r * 0.75);
      ctx.lineTo(x - r * 0.95, y + r * 0.75);
      ctx.closePath();
      break;
    case 'square':
      ctx.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
      break;
    case 'diamond':
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r * 0.75, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r * 0.75, y);
      ctx.closePath();
      break;
    case 'cross': {
      const w = r * 0.35;
      ctx.moveTo(x - w, y - r);
      ctx.lineTo(x + w, y - r);
      ctx.lineTo(x + w, y - w);
      ctx.lineTo(x + r, y - w);
      ctx.lineTo(x + r, y + w);
      ctx.lineTo(x + w, y + w);
      ctx.lineTo(x + w, y + r);
      ctx.lineTo(x - w, y + r);
      ctx.lineTo(x - w, y + w);
      ctx.lineTo(x - r, y + w);
      ctx.lineTo(x - r, y - w);
      ctx.lineTo(x - w, y - w);
      ctx.closePath();
      break;
    }
    case 'star':
      for (let i = 0; i < 10; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const radius = i % 2 === 0 ? r : r * 0.45;
        ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
      }
      ctx.closePath();
      break;
  }
}

function drawFragment(
  ctx: CanvasRenderingContext2D,
  fragment: Fragment,
  x: number,
  y: number,
  r: number,
) {
  const { colors } = theme;
  shapePath(ctx, fragment.shape, x, y, r);
  if (fragment.interference) {
    // Interference is hollow, dashed and struck through, and labelled.
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = colors.muted;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = colors.danger;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x - r * 1.2, y + r * 1.2);
    ctx.lineTo(x + r * 1.2, y - r * 1.2);
    ctx.stroke();
    ctx.fillStyle = colors.danger;
    ctx.font = canvasFont('body', 'bold');
    ctx.textAlign = 'center';
    ctx.fillText('NOISE: IGNORE', x, y + r + 34);
  } else {
    ctx.fillStyle = SHAPE_COLORS[fragment.shape];
    ctx.fill();
    ctx.strokeStyle = colors.text;
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function draw(ctx: CanvasRenderingContext2D, state: FlatlineState) {
  const { colors } = theme;

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Scanlines, for the look of an old cartridge readout.
  ctx.fillStyle = colors.surface;
  for (let y = 0; y < HEIGHT; y += 6) ctx.fillRect(0, y, WIDTH, 2);

  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('body', 'bold');
  ctx.textAlign = 'left';
  ctx.fillText(`Score ${state.score}`, 16, 30);
  ctx.fillText(`Round ${state.round}`, 16, 56);
  ctx.textAlign = 'right';
  ctx.fillText(
    `Lives ${'♥'.repeat(state.lives)}${'·'.repeat(START_LIVES - state.lives)}`,
    WIDTH - 16,
    30,
  );
  ctx.fillText(`Streak ${state.streak}`, WIDTH - 16, 56);

  // Reconstruction progress bar.
  const bar = { x: 200, y: 20, w: WIDTH - 400, h: 14 };
  ctx.fillStyle = colors.surface;
  ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
  ctx.fillStyle = colors.accent;
  ctx.fillRect(bar.x, bar.y, bar.w * reconstruction(state), bar.h);
  ctx.fillStyle = colors.muted;
  ctx.font = canvasFont('small');
  ctx.textAlign = 'center';
  ctx.fillText(
    `Memory reconstructed ${Math.round(reconstruction(state) * 100)}%  ·  Accuracy ${Math.round(accuracy(state) * 100)}%`,
    WIDTH / 2,
    52,
  );

  const centre = { x: WIDTH / 2, y: 190 };
  ctx.textAlign = 'center';
  if (state.phase === 'showing') {
    const fragment = visibleFragment(state);
    if (fragment) drawFragment(ctx, fragment, centre.x, centre.y, 70);
    ctx.fillStyle = colors.muted;
    ctx.font = canvasFont('body');
    ctx.fillText(
      `Watch the sequence. Ignore fragments marked NOISE.  ${Math.min(state.shown + 1, state.playback.length)}/${state.playback.length}`,
      WIDTH / 2,
      360,
    );
  } else if (state.phase === 'input') {
    // One slot per fragment to rebuild; filled slots show what you entered.
    const slot = 40;
    const left = WIDTH / 2 - (state.sequence.length * slot) / 2 + slot / 2;
    state.sequence.forEach((shape, i) => {
      const x = left + i * slot;
      if (i < state.inputIndex) {
        drawFragment(ctx, { shape, interference: false }, x, centre.y, 14);
      } else {
        ctx.strokeStyle = colors.muted;
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 14, centre.y - 14, 28, 28);
      }
    });
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('body');
    ctx.fillText('Rebuild it: press 1 to 6, or click or tap the pads below.', WIDTH / 2, 360);
  } else if (state.phase === 'success') {
    ctx.fillStyle = colors.accent;
    ctx.font = canvasFont('title', 'bold');
    ctx.fillText('Sequence restored', centre.x, centre.y);
  } else if (state.phase === 'error') {
    ctx.fillStyle = colors.danger;
    ctx.font = canvasFont('title', 'bold');
    ctx.fillText('Corrupted! One life lost', centre.x, centre.y);
    ctx.fillStyle = colors.muted;
    ctx.font = canvasFont('body');
    ctx.fillText('A new sequence of the same length is coming.', centre.x, centre.y + 36);
  }

  SHAPES.forEach((shape, i) => {
    const r = padRect(i);
    ctx.globalAlpha = state.phase === 'input' ? 1 : 0.45;
    ctx.fillStyle = colors.surface;
    ctx.fillRect(r.x, r.y, r.size, r.size);
    ctx.strokeStyle = colors.muted;
    ctx.lineWidth = 2;
    ctx.strokeRect(r.x, r.y, r.size, r.size);
    drawFragment(ctx, { shape, interference: false }, r.x + r.size / 2, r.y + r.size / 2 - 6, 26);
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('small', 'bold');
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), r.x + r.size / 2, r.y + r.size - 6);
  });
  ctx.globalAlpha = 1;

  if (state.phase === 'over') {
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = colors.accent;
    ctx.font = canvasFont('title', 'bold');
    ctx.fillText(`Flatline. You scored ${state.score}`, WIDTH / 2, HEIGHT / 2 - 40);
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('body');
    ctx.fillText(
      `Memory reconstructed ${Math.round(reconstruction(state) * 100)}%  ·  Accuracy ${Math.round(accuracy(state) * 100)}%  ·  Best streak ${state.bestStreak}`,
      WIDTH / 2,
      HEIGHT / 2,
    );
    ctx.fillText('Click, tap or press Enter to play again', WIDTH / 2, HEIGHT / 2 + 40);
  }
}

export const flatline: CarnivalGame = {
  id: 'flatline',
  name: 'Flatline',
  description: 'Rebuild a digital memory from its fragments. Watch, ignore the noise, repeat.',

  start(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;

    const newSeed = () => Math.floor(Math.random() * 2 ** 32);
    let state = createState(newSeed());
    const record = (score: number) => recordScore(flatline.id, score);
    const restart = () => {
      state = createState(newSeed());
    };

    const onDown = (event: PointerEvent) => {
      if (state.phase === 'over') return restart();
      const rect = canvas.getBoundingClientRect();
      const shape = padAt(
        ((event.clientX - rect.left) / rect.width) * WIDTH,
        ((event.clientY - rect.top) / rect.height) * HEIGHT,
      );
      if (shape) enter(state, shape, record);
    };
    const onKey = (event: KeyboardEvent) => {
      if (state.phase === 'over') {
        if (event.key === 'Enter' || event.key === ' ') restart();
        return;
      }
      const shape = shapeForKey(event.key);
      if (shape) enter(state, shape, record);
    };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);

    let frame = 0;
    let last = performance.now();
    const loop = (time: number) => {
      const dt = Math.min((time - last) / 1000, 0.05);
      last = time;
      step(state, dt);
      draw(ctx, state);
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

export default flatline;
