import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

export const INTEGRITY = 3;
export const HIT_POINTS = 10;
/** Clearing layer n scores n times this. */
export const CLEAR_BONUS = 100;
export const EFFECT_SECONDS = 8;
export const SLOW_FACTOR = 0.6;
export const WIDE_FACTOR = 1.6;

export const PADDLE = { y: HEIGHT - 40, width: 110, height: 12, speed: 560 } as const;
export const PROJECTILE_RADIUS = 7;
export const BASE_SPEED = 300;
export const SPEED_PER_LAYER = 45;
export const MAX_SPEED = 720;
/** The projectile never moves further than this in one collision check. */
export const MAX_SUBSTEP = 4;
/** The steepest bounce off the bar, in radians from straight up. */
export const MAX_BOUNCE_ANGLE = Math.PI / 3;

const COLUMNS = 10;
const GRID = { top: 70, side: 40, gap: 6, height: 20 } as const;
const BLOCK_WIDTH = (WIDTH - GRID.side * 2 - GRID.gap * (COLUMNS - 1)) / COLUMNS;

export type Direction = 'left' | 'right';

export type BlockKind = 'standard' | 'armored' | 'black' | 'widen' | 'slow';

/** How many hits each kind of ICE takes to break. */
export const BLOCK_HITS: Record<BlockKind, number> = {
  standard: 1,
  armored: 2,
  black: 3,
  widen: 1,
  slow: 1,
};

export interface Block {
  x: number;
  y: number;
  width: number;
  height: number;
  kind: BlockKind;
  hits: number;
}

export interface Projectile {
  x: number;
  y: number;
  /** Unit direction; the speed comes from `projectileSpeed`. */
  dx: number;
  dy: number;
}

export interface Effects {
  /** Seconds left with a wider bar. */
  wide: number;
  /** Seconds left with a slower projectile. */
  slow: number;
}

export interface KuangState {
  layer: number;
  blocks: Block[];
  paddleX: number;
  projectile: Projectile;
  effects: Effects;
  integrity: number;
  score: number;
  /**
   * The movement keys held down, by physical key, so releasing one alias (such
   * as A) doesn't cancel another that is still held (such as the left arrow).
   */
  held: Map<string, Direction>;
  /** `ready`: the projectile sits on the bar until it is launched. */
  phase: 'ready' | 'playing' | 'over';
  scoreRecorded: boolean;
}

export function blockKindAt(layer: number, row: number, column: number): BlockKind {
  if ((column + row * 3) % 7 === 3) return row % 2 === 0 ? 'widen' : 'slow';
  if (row === 0 && layer >= 3) return 'black';
  if (row <= 1 && layer >= 2) return 'armored';
  return 'standard';
}

/** Deeper layers have more rows of ICE and more of it armored. */
export function createLayer(layer: number): Block[] {
  const rows = Math.min(3 + layer, 7);
  const blocks: Block[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const kind = blockKindAt(layer, row, column);
      blocks.push({
        x: GRID.side + column * (BLOCK_WIDTH + GRID.gap),
        y: GRID.top + row * (GRID.height + GRID.gap),
        width: BLOCK_WIDTH,
        height: GRID.height,
        kind,
        hits: BLOCK_HITS[kind],
      });
    }
  }
  return blocks;
}

function restingProjectile(paddleX: number): Projectile {
  return { x: paddleX, y: PADDLE.y - PROJECTILE_RADIUS - 1, dx: 0, dy: -1 };
}

export function createState(): KuangState {
  const paddleX = WIDTH / 2;
  return {
    layer: 1,
    blocks: createLayer(1),
    paddleX,
    projectile: restingProjectile(paddleX),
    effects: { wide: 0, slow: 0 },
    integrity: INTEGRITY,
    score: 0,
    held: new Map(),
    phase: 'ready',
    scoreRecorded: false,
  };
}

export function paddleWidth(state: KuangState): number {
  return state.effects.wide > 0 ? PADDLE.width * WIDE_FACTOR : PADDLE.width;
}

/** Pixels per second: faster on every layer, slower while the slow effect lasts. */
export function projectileSpeed(state: KuangState): number {
  const speed = Math.min(BASE_SPEED + SPEED_PER_LAYER * (state.layer - 1), MAX_SPEED);
  return state.effects.slow > 0 ? speed * SLOW_FACTOR : speed;
}

/** Moves the centre of the bar to `x`, keeping it on screen. */
export function movePaddleTo(state: KuangState, x: number): void {
  const half = paddleWidth(state) / 2;
  state.paddleX = Math.min(Math.max(x, half), WIDTH - half);
}

/**
 * Sends the projectile up off the bar from where the bar is now. Returns false
 * if it was already moving.
 */
export function launch(state: KuangState): boolean {
  if (state.phase !== 'ready') return false;
  state.projectile = restingProjectile(state.paddleX);
  const angle = Math.PI / 9;
  state.projectile.dx = Math.sin(angle);
  state.projectile.dy = -Math.cos(angle);
  state.phase = 'playing';
  return true;
}

/** Starts moving the bar while the physical key `key` is held. */
export function pressKey(state: KuangState, key: string, direction: Direction): void {
  state.held.set(key, direction);
}

/** Stops the movement the physical key `key` started, if any. */
export function releaseKey(state: KuangState, key: string): void {
  state.held.delete(key);
}

/** Lets go of every movement key, for when the game can no longer hear the keys come up. */
export function releaseAllKeys(state: KuangState): void {
  state.held.clear();
}

function heldDirection(state: KuangState): number {
  const directions = [...state.held.values()];
  return Number(directions.includes('right')) - Number(directions.includes('left'));
}

/**
 * Bounces the projectile off the bar. Where it lands sets the angle: the
 * centre sends it straight up, the ends send it off at up to MAX_BOUNCE_ANGLE.
 */
export function reflectOffPaddle(state: KuangState): void {
  const p = state.projectile;
  const offset = (p.x - state.paddleX) / (paddleWidth(state) / 2);
  const angle = Math.max(-1, Math.min(1, offset)) * MAX_BOUNCE_ANGLE;
  p.dx = Math.sin(angle);
  p.dy = -Math.cos(angle);
  p.y = PADDLE.y - PROJECTILE_RADIUS;
}

function overlaps(p: Projectile, block: Block): boolean {
  const nearestX = Math.max(block.x, Math.min(p.x, block.x + block.width));
  const nearestY = Math.max(block.y, Math.min(p.y, block.y + block.height));
  return Math.hypot(p.x - nearestX, p.y - nearestY) < PROJECTILE_RADIUS;
}

/** Takes one hit off a block and scores it, breaking it and starting its effect on the last hit. */
export function hitBlock(state: KuangState, block: Block): void {
  block.hits -= 1;
  state.score += HIT_POINTS;
  if (block.hits > 0) return;
  state.blocks = state.blocks.filter((b) => b !== block);
  if (block.kind === 'widen') state.effects.wide = EFFECT_SECONDS;
  if (block.kind === 'slow') state.effects.slow = EFFECT_SECONDS;
}

/** Pushes the projectile out of the block along the shallower side and turns it round. */
function bounceOffBlock(p: Projectile, block: Block): void {
  const centreX = block.x + block.width / 2;
  const centreY = block.y + block.height / 2;
  const depthX = block.width / 2 + PROJECTILE_RADIUS - Math.abs(p.x - centreX);
  const depthY = block.height / 2 + PROJECTILE_RADIUS - Math.abs(p.y - centreY);
  if (depthX < depthY) {
    const side = Math.sign(p.x - centreX) || 1;
    p.dx = side * Math.abs(p.dx);
    p.x += side * depthX;
  } else {
    const side = Math.sign(p.y - centreY) || 1;
    p.dy = side * Math.abs(p.dy);
    p.y += side * depthY;
  }
}

function loseIntegrity(state: KuangState): void {
  state.integrity -= 1;
  if (state.integrity <= 0) {
    state.phase = 'over';
    return;
  }
  state.phase = 'ready';
  state.projectile = restingProjectile(state.paddleX);
}

function clearLayer(state: KuangState): void {
  state.score += CLEAR_BONUS * state.layer;
  state.layer += 1;
  state.blocks = createLayer(state.layer);
  state.effects = { wide: 0, slow: 0 };
  state.phase = 'ready';
  state.projectile = restingProjectile(state.paddleX);
}

/**
 * Moves the projectile `distance` pixels in steps of at most MAX_SUBSTEP, so
 * it can't pass through a block or the bar between two checks.
 */
function moveProjectile(state: KuangState, distance: number): void {
  const steps = Math.max(1, Math.ceil(distance / MAX_SUBSTEP));
  const stepLength = distance / steps;
  for (let i = 0; i < steps; i++) {
    const p = state.projectile;
    p.x += p.dx * stepLength;
    p.y += p.dy * stepLength;

    if (p.x < PROJECTILE_RADIUS) {
      p.x = PROJECTILE_RADIUS;
      p.dx = Math.abs(p.dx);
    } else if (p.x > WIDTH - PROJECTILE_RADIUS) {
      p.x = WIDTH - PROJECTILE_RADIUS;
      p.dx = -Math.abs(p.dx);
    }
    if (p.y < PROJECTILE_RADIUS) {
      p.y = PROJECTILE_RADIUS;
      p.dy = Math.abs(p.dy);
    }

    const block = state.blocks.find((b) => overlaps(p, b));
    if (block) {
      bounceOffBlock(p, block);
      hitBlock(state, block);
      if (state.blocks.length === 0) {
        clearLayer(state);
        return;
      }
    }

    const half = paddleWidth(state) / 2;
    if (
      p.dy > 0 &&
      p.y + PROJECTILE_RADIUS >= PADDLE.y &&
      p.y - PROJECTILE_RADIUS <= PADDLE.y + PADDLE.height &&
      Math.abs(p.x - state.paddleX) <= half + PROJECTILE_RADIUS
    ) {
      reflectOffPaddle(state);
    }

    if (p.y - PROJECTILE_RADIUS > HEIGHT) {
      loseIntegrity(state);
      return;
    }
  }
}

/** Advances the game by `dt` seconds. */
export function step(state: KuangState, dt: number): void {
  if (state.phase === 'over') return;

  state.effects.wide = Math.max(0, state.effects.wide - dt);
  state.effects.slow = Math.max(0, state.effects.slow - dt);

  const direction = heldDirection(state);
  movePaddleTo(state, state.paddleX + direction * PADDLE.speed * dt);

  if (state.phase === 'ready') {
    state.projectile = restingProjectile(state.paddleX);
    return;
  }
  moveProjectile(state, projectileSpeed(state) * dt);
}

/**
 * Returns the final score the first time it's asked once the round is over,
 * and undefined every other time, so a round records its score exactly once.
 */
export function takeFinalScore(state: KuangState): number | undefined {
  if (state.phase !== 'over' || state.scoreRecorded) return undefined;
  state.scoreRecorded = true;
  return state.score;
}

const BLOCK_COLORS: Record<BlockKind, string> = {
  standard: theme.colors.water,
  armored: theme.colors.muted,
  black: theme.colors.danger,
  widen: theme.colors.accent,
  slow: theme.colors.stripeB,
};

function drawBlock(ctx: CanvasRenderingContext2D, block: Block) {
  const { colors } = theme;
  const color = BLOCK_COLORS[block.kind];
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.strokeRect(block.x + 1, block.y + 1, block.width - 2, block.height - 2);
  ctx.globalAlpha = 0.25 + 0.25 * block.hits;
  ctx.fillStyle = color;
  ctx.fillRect(block.x + 4, block.y + 4, block.width - 8, block.height - 8);
  ctx.globalAlpha = 1;

  const midX = block.x + block.width / 2;
  const midY = block.y + block.height / 2;
  ctx.fillStyle = colors.background;
  ctx.strokeStyle = colors.background;
  if (block.kind === 'widen') {
    // Arrows pointing outwards: the bar gets wider.
    ctx.beginPath();
    ctx.moveTo(midX - 16, midY);
    ctx.lineTo(midX - 8, midY - 5);
    ctx.lineTo(midX - 8, midY + 5);
    ctx.moveTo(midX + 16, midY);
    ctx.lineTo(midX + 8, midY - 5);
    ctx.lineTo(midX + 8, midY + 5);
    ctx.fill();
  } else if (block.kind === 'slow') {
    // A circle: the projectile slows down.
    ctx.beginPath();
    ctx.arc(midX, midY, 5, 0, Math.PI * 2);
    ctx.stroke();
  } else if (BLOCK_HITS[block.kind] > 1) {
    // One notch for every hit the block can still take.
    for (let i = 0; i < block.hits; i++) {
      ctx.fillRect(midX - (block.hits * 8) / 2 + i * 8 + 1, midY - 3, 6, 6);
    }
  }
}

function drawCentred(ctx: CanvasRenderingContext2D, lines: string[], y: number) {
  ctx.textAlign = 'center';
  ctx.fillStyle = theme.colors.text;
  ctx.font = canvasFont('body');
  lines.forEach((line, i) => ctx.fillText(line, WIDTH / 2, y + i * 26));
}

function draw(ctx: CanvasRenderingContext2D, state: KuangState) {
  const { colors } = theme;

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // A perspective grid under the ICE.
  ctx.strokeStyle = colors.surface;
  ctx.lineWidth = 1;
  for (let x = 0; x <= WIDTH; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 50);
    ctx.lineTo(WIDTH / 2 + (x - WIDTH / 2) * 1.6, HEIGHT);
    ctx.stroke();
  }
  for (let y = 60; y < HEIGHT; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(WIDTH, y);
    ctx.stroke();
  }

  for (const block of state.blocks) drawBlock(ctx, block);

  const width = paddleWidth(state);
  ctx.fillStyle = state.effects.wide > 0 ? colors.accent : colors.text;
  ctx.fillRect(state.paddleX - width / 2, PADDLE.y, width, PADDLE.height);

  const p = state.projectile;
  ctx.strokeStyle = state.effects.slow > 0 ? colors.stripeB : colors.accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - PROJECTILE_RADIUS);
  ctx.lineTo(p.x + PROJECTILE_RADIUS, p.y);
  ctx.lineTo(p.x, p.y + PROJECTILE_RADIUS);
  ctx.lineTo(p.x - PROJECTILE_RADIUS, p.y);
  ctx.closePath();
  ctx.stroke();

  // Heads-up display.
  ctx.font = canvasFont('body', 'bold');
  ctx.fillStyle = colors.text;
  ctx.textAlign = 'left';
  ctx.fillText(`Score ${state.score}`, 16, 32);
  ctx.textAlign = 'center';
  ctx.fillText(`Layer ${state.layer}`, WIDTH / 2, 32);
  ctx.textAlign = 'right';
  ctx.fillText('Integrity', WIDTH - 16 - INTEGRITY * 18, 32);
  for (let i = 0; i < INTEGRITY; i++) {
    ctx.fillStyle = i < state.integrity ? colors.danger : colors.surface;
    ctx.fillRect(WIDTH - 16 - (INTEGRITY - i) * 18 + 4, 20, 12, 12);
  }

  ctx.font = canvasFont('small', 'bold');
  ctx.textAlign = 'left';
  const active = [
    { label: 'WIDE BAR', left: state.effects.wide, color: colors.accent },
    { label: 'SLOW', left: state.effects.slow, color: colors.stripeB },
  ].filter((effect) => effect.left > 0);
  active.forEach((effect, i) => {
    const x = 16 + i * 150;
    ctx.fillStyle = effect.color;
    ctx.fillText(effect.label, x, HEIGHT - 10);
    ctx.fillRect(x + 72, HEIGHT - 20, (effect.left / EFFECT_SECONDS) * 60, 8);
  });

  if (state.phase === 'ready') {
    drawCentred(
      ctx,
      [
        '← → or A D, or drag, to move the bar',
        'Space, Enter or tap to launch',
        'Yellow ICE widens the bar, white ICE slows the projectile',
      ],
      PADDLE.y - 150,
    );
  }

  if (state.phase === 'over') {
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = colors.accent;
    ctx.font = canvasFont('title', 'bold');
    ctx.fillText(`Flatlined on layer ${state.layer}. Score ${state.score}`, WIDTH / 2, HEIGHT / 2);
    drawCentred(ctx, ['Press Space or tap to jack in again'], HEIGHT / 2 + 40);
  }
}

const LEFT_KEYS = ['ArrowLeft', 'a', 'A'];
const RIGHT_KEYS = ['ArrowRight', 'd', 'D'];
const ACTION_KEYS = [' ', 'Enter'];

export const kuangGradeMarkII: CarnivalGame = {
  id: 'kuang-grade-mark-ii',
  name: 'Kuang Grade Mark II',
  description:
    'Steer the icebreaker through layers of corporate ICE before your integrity runs out.',

  start(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const touchAction = canvas.style.touchAction;
    // Dragging on a touch screen moves the bar instead of scrolling the page.
    canvas.style.touchAction = 'none';

    let state = createState();

    const act = () => {
      if (state.phase === 'over') state = createState();
      else launch(state);
    };

    // The physical key, so it comes up as the same key even if Shift changed `event.key`.
    const physicalKey = (event: KeyboardEvent) => event.code || event.key;
    const onKeyDown = (event: KeyboardEvent) => {
      if (LEFT_KEYS.includes(event.key)) pressKey(state, physicalKey(event), 'left');
      else if (RIGHT_KEYS.includes(event.key)) pressKey(state, physicalKey(event), 'right');
      else if (ACTION_KEYS.includes(event.key)) {
        if (!event.repeat) act();
      } else return;
      event.preventDefault();
    };
    const onKeyUp = (event: KeyboardEvent) => releaseKey(state, physicalKey(event));
    // A key let go in another window never sends keyup here.
    const onBlur = () => releaseAllKeys(state);
    const onVisibilityChange = () => {
      if (document.hidden) releaseAllKeys(state);
    };
    const toCanvasX = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return ((event.clientX - rect.left) / rect.width) * WIDTH;
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' || event.buttons > 0) {
        movePaddleTo(state, toCanvasX(event));
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (state.phase !== 'over') movePaddleTo(state, toCanvasX(event));
      act();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);

    let frame = 0;
    let last = performance.now();
    const loop = (time: number) => {
      // Cap the step so a background tab doesn't teleport everything.
      const dt = Math.min((time - last) / 1000, 0.05);
      last = time;
      step(state, dt);
      const finalScore = takeFinalScore(state);
      if (finalScore !== undefined) recordScore(kuangGradeMarkII.id, finalScore);
      draw(ctx, state);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.style.touchAction = touchAction;
    };
  },
};

export default kuangGradeMarkII;
