import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

export const DECK = { x: WIDTH / 2, y: HEIGHT - 110 } as const;
export const DECK_RADIUS = 30;
export const ENEMY_RADIUS = 14;
export const MAX_INTEGRITY = 5;
export const MAX_LEVEL = 10;
/** Constructs destroyed per level. */
export const LEVEL_EVERY = 6;
/** Characters a command can contain. Anything else typed is ignored. */
export const ALPHABET = /^[a-z.-]$/;
/** The on-screen button that drops the lock, for keyboards without Backspace. */
export const RELEASE_BUTTON = { x: WIDTH - 170, y: 8, width: 160, height: 34 } as const;

/**
 * Fictional, harmless commands, from short to long. Later levels draw from the
 * longer lists.
 */
export const COMMANDS: readonly (readonly string[])[] = [
  ['ping', 'echo', 'sync', 'scan', 'loop', 'fork', 'jack', 'node', 'port', 'byte', 'hash', 'glow'],
  ['splice', 'cipher', 'reboot', 'kernel', 'uplink', 'vector', 'tunnel', 'sprawl', 'daemon'],
  ['ice-break', 'ghost-run', 'neon-veil', 'data-jack', 'deck-sync', 'glass-key', 'wire-dance'],
  ['run.ghost-shell', 'deck.cool-down', 'net.slip-stream', 'grid.soft-reset', 'veil.neon-weave'],
];

export interface Enemy {
  id: number;
  command: string;
  /** How many characters of the command have been typed. */
  typed: number;
  x: number;
  y: number;
  /** Pixels per second, towards the deck. */
  speed: number;
}

export interface Effect {
  kind: 'beam' | 'burst' | 'breach';
  x: number;
  y: number;
  age: number;
}

export interface ConsoleCowboyState {
  enemies: Enemy[];
  effects: Effect[];
  /** The construct every keystroke goes to, once one is locked. */
  targetId: number | null;
  integrity: number;
  score: number;
  /** Added to the score when the round ends. */
  bonus: number;
  streak: number;
  bestStreak: number;
  correct: number;
  errors: number;
  destroyed: number;
  level: number;
  spawnTimer: number;
  nextId: number;
  /** Seconds left on the red flash after a wrong key. */
  errorFlash: number;
  phase: 'ready' | 'playing' | 'over';
  /** Whether the final score has been handed out for recording. */
  claimed: boolean;
  rng: () => number;
}

export function createState(rng: () => number = Math.random): ConsoleCowboyState {
  return {
    enemies: [],
    effects: [],
    targetId: null,
    integrity: MAX_INTEGRITY,
    score: 0,
    bonus: 0,
    streak: 0,
    bestStreak: 0,
    correct: 0,
    errors: 0,
    destroyed: 0,
    level: 1,
    spawnTimer: 0.5,
    nextId: 1,
    errorFlash: 0,
    phase: 'ready',
    claimed: false,
    rng,
  };
}

/** Leaves the intro screen and starts the round. */
export function begin(state: ConsoleCowboyState): void {
  if (state.phase === 'ready') state.phase = 'playing';
}

/**
 * Replaces a finished round with a fresh one that starts straight away, and
 * leaves a round in any other phase alone.
 */
export function restart(state: ConsoleCowboyState): ConsoleCowboyState {
  if (state.phase !== 'over') return state;
  const next = createState(state.rng);
  begin(next);
  return next;
}

/** Whether a point on the canvas is on the Release target button. */
export function hitsReleaseButton(x: number, y: number): boolean {
  const b = RELEASE_BUTTON;
  return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
}

export function levelFor(destroyed: number): number {
  return Math.min(MAX_LEVEL, 1 + Math.floor(destroyed / LEVEL_EVERY));
}

/** Seconds between new constructs. */
export function spawnInterval(level: number): number {
  return Math.max(1, 2.8 - 0.2 * (level - 1));
}

export function enemySpeed(level: number): number {
  return 28 + 6 * level;
}

/** The longest command list a level draws from. */
export function maxTier(level: number): number {
  return Math.min(COMMANDS.length - 1, Math.floor((level - 1) / 2));
}

/** ×1, plus 1 for every 10 keys in the current streak, up to ×5. */
export function multiplier(streak: number): number {
  return 1 + Math.min(4, Math.floor(streak / 10));
}

export function accuracy(state: ConsoleCowboyState): number {
  const keys = state.correct + state.errors;
  return keys === 0 ? 0 : state.correct / keys;
}

/** Half the round's points, scaled by accuracy: a perfect round earns +50%. */
export function accuracyBonus(state: ConsoleCowboyState): number {
  return Math.round((state.score * accuracy(state)) / 2);
}

/**
 * Picks a command for a new construct. It avoids first letters already on
 * screen when it can, so the first key usually names one construct.
 */
export function pickCommand(level: number, taken: ReadonlySet<string>, rng: () => number): string {
  const top = maxTier(level);
  const tier = top === 0 || rng() < 0.6 ? top : Math.floor(rng() * top);
  const pool = COMMANDS[tier];
  const fresh = pool.filter((command) => !taken.has(command[0]));
  const choices = fresh.length > 0 ? fresh : pool;
  return choices[Math.min(choices.length - 1, Math.floor(rng() * choices.length))];
}

export function distanceToDeck(enemy: Enemy): number {
  return Math.hypot(enemy.x - DECK.x, enemy.y - DECK.y);
}

/**
 * The construct a first key locks onto: of those whose command starts with
 * it, the closest to the deck, then the oldest.
 */
export function chooseTarget(enemies: readonly Enemy[], char: string): Enemy | undefined {
  return enemies
    .filter((enemy) => enemy.command[0] === char)
    .sort((a, b) => distanceToDeck(a) - distanceToDeck(b) || a.id - b.id)[0];
}

export function spawnEnemy(state: ConsoleCowboyState): Enemy {
  const taken = new Set(state.enemies.map((enemy) => enemy.command[0]));
  const enemy: Enemy = {
    id: state.nextId++,
    command: pickCommand(state.level, taken, state.rng),
    typed: 0,
    x: 60 + state.rng() * (WIDTH - 120),
    y: -ENEMY_RADIUS,
    speed: enemySpeed(state.level),
  };
  state.enemies.push(enemy);
  return enemy;
}

function registerError(state: ConsoleCowboyState): void {
  state.errors += 1;
  state.streak = 0;
  state.errorFlash = 0.25;
}

export type KeyResult = 'ignored' | 'miss' | 'hit' | 'destroyed';

/** Handles one typed character. */
export function typeChar(state: ConsoleCowboyState, raw: string): KeyResult {
  const char = raw.toLowerCase();
  if (state.phase !== 'playing' || !ALPHABET.test(char)) return 'ignored';

  let target = state.enemies.find((enemy) => enemy.id === state.targetId);
  if (!target) {
    if (state.enemies.length === 0) return 'ignored';
    target = chooseTarget(state.enemies, char);
    if (!target) {
      registerError(state);
      return 'miss';
    }
    state.targetId = target.id;
  }

  if (target.command[target.typed] !== char) {
    registerError(state);
    return 'miss';
  }

  target.typed += 1;
  state.correct += 1;
  state.streak += 1;
  state.bestStreak = Math.max(state.bestStreak, state.streak);
  state.effects.push({ kind: 'beam', x: target.x, y: target.y, age: 0 });

  if (target.typed < target.command.length) return 'hit';

  state.score += 10 * target.command.length * multiplier(state.streak);
  state.destroyed += 1;
  state.level = levelFor(state.destroyed);
  state.enemies = state.enemies.filter((enemy) => enemy !== target);
  state.effects.push({ kind: 'burst', x: target.x, y: target.y, age: 0 });
  state.targetId = null;
  return 'destroyed';
}

/** Drops the lock, so the next key can pick another construct. */
export function releaseTarget(state: ConsoleCowboyState): void {
  const target = state.enemies.find((enemy) => enemy.id === state.targetId);
  if (target) target.typed = 0;
  state.targetId = null;
}

function endRound(state: ConsoleCowboyState): void {
  state.bonus = accuracyBonus(state);
  state.score += state.bonus;
  state.targetId = null;
  state.phase = 'over';
}

/** Advances the game by `dt` seconds. */
export function step(state: ConsoleCowboyState, dt: number): void {
  for (const effect of state.effects) effect.age += dt;
  state.effects = state.effects.filter((effect) => effect.age < 0.4);
  state.errorFlash = Math.max(0, state.errorFlash - dt);
  if (state.phase !== 'playing') return;

  state.spawnTimer -= dt;
  while (state.spawnTimer <= 0) {
    spawnEnemy(state);
    state.spawnTimer += spawnInterval(state.level);
  }

  const remaining: Enemy[] = [];
  for (const enemy of state.enemies) {
    const distance = distanceToDeck(enemy);
    const travel = Math.min(distance, enemy.speed * dt);
    if (distance > 0) {
      enemy.x += ((DECK.x - enemy.x) / distance) * travel;
      enemy.y += ((DECK.y - enemy.y) / distance) * travel;
    }
    if (distanceToDeck(enemy) <= DECK_RADIUS + ENEMY_RADIUS) {
      state.integrity -= 1;
      state.streak = 0;
      state.effects.push({ kind: 'breach', x: enemy.x, y: enemy.y, age: 0 });
      if (state.targetId === enemy.id) state.targetId = null;
    } else {
      remaining.push(enemy);
    }
  }
  state.enemies = remaining;

  if (state.integrity <= 0) {
    state.integrity = 0;
    endRound(state);
  }
}

/**
 * The final score, the first time it's asked for after the round ends, and
 * undefined otherwise. The game records whatever this returns.
 */
export function claimFinalScore(state: ConsoleCowboyState): number | undefined {
  if (state.phase !== 'over' || state.claimed) return undefined;
  state.claimed = true;
  return state.score;
}

function labelBox(ctx: CanvasRenderingContext2D, enemy: Enemy) {
  const width = ctx.measureText(enemy.command).width + 16;
  const x = Math.min(WIDTH - width - 4, Math.max(4, enemy.x - width / 2));
  return { x, y: enemy.y + ENEMY_RADIUS + 6, width, height: 26 };
}

function drawEnemy(ctx: CanvasRenderingContext2D, enemy: Enemy, locked: boolean) {
  const { colors } = theme;
  const r = ENEMY_RADIUS;

  ctx.fillStyle = locked ? colors.accent : colors.danger;
  ctx.beginPath();
  ctx.moveTo(enemy.x, enemy.y - r);
  ctx.lineTo(enemy.x + r, enemy.y);
  ctx.lineTo(enemy.x, enemy.y + r);
  ctx.lineTo(enemy.x - r, enemy.y);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = colors.background;
  ctx.fillRect(enemy.x - 3, enemy.y - 3, 6, 6);

  ctx.font = canvasFont('body', 'bold');
  const box = labelBox(ctx, enemy);
  ctx.fillStyle = colors.surface;
  ctx.fillRect(box.x, box.y, box.width, box.height);
  if (locked) {
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(box.x, box.y, box.width, box.height);
  }
  const done = enemy.command.slice(0, enemy.typed);
  const rest = enemy.command.slice(enemy.typed);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colors.accent;
  ctx.fillText(done, box.x + 8, box.y + box.height / 2);
  ctx.fillStyle = colors.text;
  ctx.fillText(rest, box.x + 8 + ctx.measureText(done).width, box.y + box.height / 2);
  ctx.textBaseline = 'alphabetic';
}

function drawOverlay(ctx: CanvasRenderingContext2D, title: string, lines: string[]) {
  const { colors } = theme;
  ctx.fillStyle = colors.background;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.fillStyle = colors.accent;
  ctx.font = canvasFont('title', 'bold');
  ctx.fillText(title, WIDTH / 2, 130);
  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('body');
  lines.forEach((line, i) => ctx.fillText(line, WIDTH / 2, 185 + i * 32));
}

function draw(ctx: CanvasRenderingContext2D, state: ConsoleCowboyState) {
  const { colors } = theme;

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Cyberspace grid.
  ctx.strokeStyle = colors.surface;
  ctx.lineWidth = 1;
  for (let x = 0; x <= WIDTH; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, HEIGHT);
    ctx.stroke();
  }
  for (let y = 0; y <= HEIGHT; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(WIDTH, y);
    ctx.stroke();
  }

  for (const effect of state.effects) {
    ctx.globalAlpha = 1 - effect.age / 0.4;
    if (effect.kind === 'beam') {
      ctx.strokeStyle = colors.water;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(DECK.x, DECK.y - DECK_RADIUS);
      ctx.lineTo(effect.x, effect.y);
      ctx.stroke();
    } else {
      ctx.strokeStyle = effect.kind === 'burst' ? colors.accent : colors.danger;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(effect.x, effect.y, 10 + effect.age * 120, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // The locked construct is drawn last, so its command is never covered.
  const others = state.enemies.filter((enemy) => enemy.id !== state.targetId);
  const target = state.enemies.find((enemy) => enemy.id === state.targetId);
  for (const enemy of others) drawEnemy(ctx, enemy, false);
  if (target) drawEnemy(ctx, target, true);

  // The deck.
  ctx.fillStyle = colors.water;
  ctx.beginPath();
  ctx.moveTo(DECK.x - DECK_RADIUS - 10, DECK.y + DECK_RADIUS / 2);
  ctx.lineTo(DECK.x, DECK.y - DECK_RADIUS);
  ctx.lineTo(DECK.x + DECK_RADIUS + 10, DECK.y + DECK_RADIUS / 2);
  ctx.closePath();
  ctx.fill();

  // Status bar.
  const barY = HEIGHT - 34;
  ctx.fillStyle = colors.surface;
  ctx.fillRect(0, barY, WIDTH, 34);
  ctx.font = canvasFont('body', 'bold');
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.text;
  ctx.fillText(`Score ${state.score}`, 16, barY + 17);
  ctx.fillText(`Streak ${state.streak} ×${multiplier(state.streak)}`, 150, barY + 17);
  ctx.fillText(`Level ${state.level}`, 330, barY + 17);
  ctx.textAlign = 'right';
  ctx.fillText('Integrity', WIDTH - 16 - MAX_INTEGRITY * 22, barY + 17);
  for (let i = 0; i < MAX_INTEGRITY; i++) {
    ctx.fillStyle = i < state.integrity ? colors.water : colors.background;
    ctx.fillRect(WIDTH - 16 - (MAX_INTEGRITY - i) * 22 + 4, barY + 9, 16, 16);
  }

  // The active input, above the status bar.
  const typed = target ? target.command.slice(0, target.typed) : '';
  ctx.textAlign = 'center';
  ctx.font = canvasFont('title', 'bold');
  ctx.fillStyle = state.errorFlash > 0 ? colors.danger : colors.accent;
  if (state.phase === 'playing') ctx.fillText(`> ${typed}_`, DECK.x, HEIGHT - 57);
  ctx.textBaseline = 'alphabetic';

  if (state.phase === 'playing') {
    ctx.font = canvasFont('small');
    ctx.fillStyle = colors.muted;
    ctx.textAlign = 'left';
    ctx.fillText('Type a command to lock on. Backspace or Release target drops the lock.', 12, 22);

    const b = RELEASE_BUTTON;
    ctx.globalAlpha = target ? 1 : 0.5;
    ctx.fillStyle = colors.surface;
    ctx.fillRect(b.x, b.y, b.width, b.height);
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(b.x, b.y, b.width, b.height);
    ctx.fillStyle = colors.accent;
    ctx.font = canvasFont('body', 'bold');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Release target', b.x + b.width / 2, b.y + b.height / 2);
    ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha = 1;
  }

  if (state.phase === 'ready') {
    drawOverlay(ctx, 'Console Cowboy', [
      'ICE is closing on your deck. Type the command under a construct to destroy it.',
      'Your first key locks onto the closest construct starting with that letter.',
      'Backspace or Release target drops the lock. Wrong keys break your streak.',
      'Five breaches and you flatline. On a touch screen, tap to open the keyboard.',
      'Press Enter or tap to jack in.',
    ]);
  } else if (state.phase === 'over') {
    drawOverlay(ctx, `Flatlined! You scored ${state.score}`, [
      `Destroyed ${state.destroyed} constructs, reached level ${state.level}.`,
      `Accuracy ${Math.round(accuracy(state) * 100)}% (bonus +${state.bonus}), best streak ${state.bestStreak}.`,
      'Press Enter or tap to play again.',
    ]);
  }
}

export const consoleCowboy: CarnivalGame = {
  id: 'console-cowboy',
  name: 'Console Cowboy',
  description: 'Type the commands on incoming ICE before it breaches your deck.',

  start(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;

    let state = createState();

    // A hidden text field, so touch screens can bring up their keyboard.
    const input = document.createElement('input');
    input.type = 'text';
    input.setAttribute('aria-label', 'Type commands here');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocorrect', 'off');
    input.spellcheck = false;
    Object.assign(input.style, {
      position: 'fixed',
      left: '0',
      bottom: '0',
      width: '1px',
      height: '1px',
      opacity: '0',
      fontSize: '16px',
      pointerEvents: 'none',
    });
    canvas.after(input);

    const startOrRestart = () => {
      state = restart(state);
      begin(state);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const onLink = event.target instanceof HTMLAnchorElement;
      if (event.key === 'Enter') {
        if (onLink || state.phase === 'playing') return;
        event.preventDefault();
        startOrRestart();
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        releaseTarget(state);
      } else if (event.key.length === 1) {
        // Keep typing from scrolling the page or opening the browser's find bar.
        event.preventDefault();
        if (!event.repeat) typeChar(state, event.key);
      }
    };
    // Some touch keyboards send no usable key in keydown, only the text.
    const onInput = () => {
      for (const char of input.value) typeChar(state, char);
      input.value = '';
    };
    const onDown = (event: PointerEvent) => {
      if (state.phase !== 'playing') {
        startOrRestart();
      } else {
        const rect = canvas.getBoundingClientRect();
        const x = ((event.clientX - rect.left) * WIDTH) / rect.width;
        const y = ((event.clientY - rect.top) * HEIGHT) / rect.height;
        if (hitsReleaseButton(x, y)) releaseTarget(state);
      }
      input.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKeyDown);
    input.addEventListener('input', onInput);
    canvas.addEventListener('pointerdown', onDown);

    let frame = 0;
    let last = performance.now();
    const loop = (time: number) => {
      // Cap the step so a background tab doesn't teleport everything.
      const dt = Math.min((time - last) / 1000, 0.05);
      last = time;
      step(state, dt);
      const final = claimFinalScore(state);
      if (final !== undefined) recordScore(consoleCowboy.id, final);
      draw(ctx, state);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      input.removeEventListener('input', onInput);
      canvas.removeEventListener('pointerdown', onDown);
      input.remove();
    };
  },
};

export default consoleCowboy;
