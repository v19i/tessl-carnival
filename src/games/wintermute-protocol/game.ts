import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

export const CODE_LENGTH = 4;
export const MAX_ATTEMPTS = 10;
export const SYMBOL_COUNT = 6;
/** The glyphs the AI transmits with, one per symbol index. */
export const GLYPHS = ['Λ', 'Ψ', 'Ω', 'Σ', 'Δ', 'Φ'] as const;
const GLYPH_COLORS = [
  theme.colors.accent,
  theme.colors.water,
  theme.colors.stripeA,
  theme.colors.text,
  theme.colors.muted,
  theme.colors.danger,
] as const;

export interface Feedback {
  /** Right symbol in the right position. */
  locked: number;
  /** Right symbol in the wrong position. */
  drifting: number;
}

export interface Attempt {
  guess: number[];
  feedback: Feedback;
}

export interface WintermuteState {
  secret: number[];
  attempts: Attempt[];
  /** The guess being typed, symbol indexes from 0 to SYMBOL_COUNT - 1. */
  current: number[];
  phase: 'playing' | 'won' | 'lost';
  score: number;
  /** Why the last action was refused, or an empty string. */
  message: string;
}

/** A hidden sequence of CODE_LENGTH symbols. Symbols may repeat. */
export function createSecret(random: () => number = Math.random): number[] {
  return Array.from({ length: CODE_LENGTH }, () =>
    Math.min(SYMBOL_COUNT - 1, Math.floor(random() * SYMBOL_COUNT)),
  );
}

export function createState(random: () => number = Math.random): WintermuteState {
  return {
    secret: createSecret(random),
    attempts: [],
    current: [],
    phase: 'playing',
    score: 0,
    message: '',
  };
}

/**
 * Counts locked and drifting symbols. Each symbol in the secret is matched at
 * most once, so repeated symbols are never counted twice.
 */
export function compareGuess(secret: readonly number[], guess: readonly number[]): Feedback {
  let locked = 0;
  const secretLeft = new Array<number>(SYMBOL_COUNT).fill(0);
  const guessLeft = new Array<number>(SYMBOL_COUNT).fill(0);
  for (let i = 0; i < secret.length; i++) {
    if (secret[i] === guess[i]) {
      locked += 1;
    } else {
      secretLeft[secret[i]] += 1;
      guessLeft[guess[i]] += 1;
    }
  }
  let drifting = 0;
  for (let s = 0; s < SYMBOL_COUNT; s++) drifting += Math.min(secretLeft[s], guessLeft[s]);
  return { locked, drifting };
}

/** Returns why a guess can't be sent, or null when it can. */
export function validateGuess(guess: readonly number[]): string | null {
  if (guess.length !== CODE_LENGTH) return `A guess needs ${CODE_LENGTH} symbols`;
  if (guess.some((s) => !Number.isInteger(s) || s < 0 || s >= SYMBOL_COUNT)) {
    return 'Unknown symbol';
  }
  return null;
}

/** 100 points for cracking the code, plus 50 for every attempt left unused. */
export function scoreFor(won: boolean, attemptsUsed: number): number {
  return won ? 100 + 50 * (MAX_ATTEMPTS - attemptsUsed) : 0;
}

export function attemptsLeft(state: WintermuteState): number {
  return MAX_ATTEMPTS - state.attempts.length;
}

/** Adds a symbol to the guess being typed. Returns false if nothing changed. */
export function addSymbol(state: WintermuteState, symbol: number): boolean {
  if (state.phase !== 'playing' || state.current.length >= CODE_LENGTH) return false;
  if (!Number.isInteger(symbol) || symbol < 0 || symbol >= SYMBOL_COUNT) return false;
  state.current.push(symbol);
  state.message = '';
  return true;
}

/** Removes the last symbol of the guess being typed. */
export function removeSymbol(state: WintermuteState): boolean {
  if (state.phase !== 'playing' || state.current.length === 0) return false;
  state.current.pop();
  state.message = '';
  return true;
}

/** Sends the typed guess. Returns false, with a message, if it was refused. */
export function submitGuess(state: WintermuteState): boolean {
  if (state.phase !== 'playing') return false;
  const error = validateGuess(state.current);
  if (error) {
    state.message = error;
    return false;
  }
  const guess = state.current;
  const feedback = compareGuess(state.secret, guess);
  state.attempts.push({ guess, feedback });
  state.current = [];
  state.message = '';
  if (feedback.locked === CODE_LENGTH) {
    state.phase = 'won';
    state.score = scoreFor(true, state.attempts.length);
  } else if (state.attempts.length >= MAX_ATTEMPTS) {
    state.phase = 'lost';
    state.score = scoreFor(false, state.attempts.length);
  }
  return true;
}

export type ButtonAction =
  { kind: 'symbol'; symbol: number } | { kind: 'delete' } | { kind: 'send' };

export interface Button {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  action: ButtonAction;
}

const BUTTON_Y = HEIGHT - 58;
const BUTTON_H = 44;

/** The on-screen keypad, for mouse and touch. */
export const BUTTONS: readonly Button[] = [
  ...GLYPHS.map((glyph, symbol) => ({
    x: 24 + symbol * 58,
    y: BUTTON_Y,
    w: 50,
    h: BUTTON_H,
    label: glyph,
    action: { kind: 'symbol', symbol } as const,
  })),
  { x: 382, y: BUTTON_Y, w: 70, h: BUTTON_H, label: 'Delete', action: { kind: 'delete' } },
  { x: 460, y: BUTTON_Y, w: 80, h: BUTTON_H, label: 'Send', action: { kind: 'send' } },
];

export function buttonAt(x: number, y: number): Button | undefined {
  return BUTTONS.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
}

export function pressButton(state: WintermuteState, action: ButtonAction): boolean {
  if (action.kind === 'symbol') return addSymbol(state, action.symbol);
  if (action.kind === 'delete') return removeSymbol(state);
  return submitGuess(state);
}

/** Keys 1 to 6 type a symbol, Backspace deletes and Enter sends. */
export function actionForKey(key: string): ButtonAction | undefined {
  const digit = Number(key);
  if (key.length === 1 && Number.isInteger(digit) && digit >= 1 && digit <= SYMBOL_COUNT) {
    return { kind: 'symbol', symbol: digit - 1 };
  }
  if (key === 'Backspace' || key === 'Delete') return { kind: 'delete' };
  if (key === 'Enter') return { kind: 'send' };
  return undefined;
}

const ROW_TOP = 64;
const ROW_H = 30;
const CELL = 26;

function drawGlyph(ctx: CanvasRenderingContext2D, symbol: number, x: number, y: number) {
  ctx.fillStyle = theme.colors.surface;
  ctx.fillRect(x, y, CELL, CELL);
  ctx.fillStyle = GLYPH_COLORS[symbol];
  ctx.font = canvasFont('body', 'bold');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(GLYPHS[symbol], x + CELL / 2, y + CELL / 2 + 1);
}

function draw(ctx: CanvasRenderingContext2D, state: WintermuteState) {
  const { colors } = theme;

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = colors.accent;
  ctx.font = canvasFont('title', 'bold');
  ctx.textAlign = 'left';
  ctx.fillText('WINTERMUTE PROTOCOL', 24, 44);

  // Transmission log: one row per attempt.
  for (let row = 0; row < MAX_ATTEMPTS; row++) {
    const y = ROW_TOP + row * ROW_H;
    ctx.fillStyle = colors.muted;
    ctx.font = canvasFont('small');
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(row + 1), 46, y + CELL / 2);

    const attempt = state.attempts[row];
    const typing = row === state.attempts.length && state.phase === 'playing';
    for (let i = 0; i < CODE_LENGTH; i++) {
      const x = 56 + i * (CELL + 6);
      const symbol = attempt ? attempt.guess[i] : typing ? state.current[i] : undefined;
      if (symbol === undefined) {
        ctx.strokeStyle = typing ? colors.accent : colors.surface;
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, CELL - 2, CELL - 2);
      } else {
        drawGlyph(ctx, symbol, x, y);
      }
    }
    if (attempt) {
      ctx.textAlign = 'left';
      ctx.font = canvasFont('small', 'bold');
      ctx.fillStyle = colors.accent;
      ctx.fillText(`${attempt.feedback.locked} locked`, 196, y + CELL / 2);
      ctx.fillStyle = colors.water;
      ctx.fillText(`${attempt.feedback.drifting} drifting`, 276, y + CELL / 2);
    }
  }
  ctx.textBaseline = 'alphabetic';

  // Rules and controls.
  const rules = [
    'The AI hides a 4-symbol sequence.',
    'Symbols can repeat.',
    '',
    'After each guess it reports:',
    '  locked: right symbol, right place',
    '  drifting: right symbol, wrong place',
    'It never says which symbols those are.',
    '',
    'Keys 1-6 type a symbol, Backspace',
    'deletes, Enter sends. Or tap the keypad.',
    '',
    'Crack it: 100 points + 50 per',
    'attempt left. 10 attempts in all.',
  ];
  ctx.textAlign = 'left';
  ctx.font = canvasFont('small');
  ctx.fillStyle = colors.text;
  rules.forEach((line, i) => ctx.fillText(line, 470, 80 + i * 20));
  ctx.fillStyle = colors.accent;
  ctx.font = canvasFont('body', 'bold');
  ctx.fillText(`Attempts left ${attemptsLeft(state)}`, 470, 370);
  if (state.message) {
    ctx.fillStyle = colors.danger;
    ctx.font = canvasFont('small', 'bold');
    ctx.fillText(state.message, 470, 396);
  }

  // Keypad.
  for (const button of BUTTONS) {
    ctx.fillStyle = colors.surface;
    ctx.fillRect(button.x, button.y, button.w, button.h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (button.action.kind === 'symbol') {
      ctx.fillStyle = GLYPH_COLORS[button.action.symbol];
      ctx.font = canvasFont('title', 'bold');
      ctx.fillText(button.label, button.x + button.w / 2, button.y + button.h / 2);
      ctx.fillStyle = colors.muted;
      ctx.font = canvasFont('small');
      ctx.fillText(String(button.action.symbol + 1), button.x + 8, button.y + 10);
    } else {
      ctx.fillStyle = button.action.kind === 'send' ? colors.accent : colors.text;
      ctx.font = canvasFont('body', 'bold');
      ctx.fillText(button.label, button.x + button.w / 2, button.y + button.h / 2);
    }
  }
  ctx.textBaseline = 'alphabetic';

  if (state.phase !== 'playing') {
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.font = canvasFont('title', 'bold');
    ctx.fillStyle = state.phase === 'won' ? colors.accent : colors.danger;
    const title =
      state.phase === 'won'
        ? `Decrypted! You scored ${state.score}`
        : 'Transmission lost. You scored 0';
    ctx.fillText(title, WIDTH / 2, HEIGHT / 2 - 40);
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('body');
    ctx.fillText('The sequence was', WIDTH / 2, HEIGHT / 2);
    state.secret.forEach((symbol, i) =>
      drawGlyph(ctx, symbol, WIDTH / 2 - 62 + i * (CELL + 6), HEIGHT / 2 + 16),
    );
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('body');
    ctx.fillText('Click, tap or press Enter to play again', WIDTH / 2, HEIGHT / 2 + 80);
  }
}

export const wintermuteProtocol: CarnivalGame = {
  id: 'wintermute-protocol',
  name: 'Wintermute Protocol',
  description: 'Crack the hidden sequence a mysterious AI transmits. Fewer attempts score more.',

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
    // Record as soon as an input ends the round, so a quick restart or leaving
    // the booth before the next frame cannot lose the score.
    const recordIfFinished = () => {
      if (state.phase !== 'playing' && !scoreRecorded) {
        recordScore(wintermuteProtocol.id, state.score);
        scoreRecorded = true;
      }
    };
    const onDown = (event: PointerEvent) => {
      if (state.phase !== 'playing') return restart();
      const rect = canvas.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
      const y = ((event.clientY - rect.top) / rect.height) * HEIGHT;
      const button = buttonAt(x, y);
      if (button) pressButton(state, button.action);
      recordIfFinished();
    };
    const onKey = (event: KeyboardEvent) => {
      const action = actionForKey(event.key);
      if (!action) return;
      event.preventDefault();
      if (state.phase !== 'playing') {
        if (action.kind === 'send' && !event.repeat) restart();
        return;
      }
      pressButton(state, action);
      recordIfFinished();
    };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);

    let frame = 0;
    const loop = () => {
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

export default wintermuteProtocol;
