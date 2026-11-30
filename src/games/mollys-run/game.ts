import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

/** Size of one map tile in pixels. The map is 25 by 14 tiles, with the HUD below it. */
export const TILE = 32;
export const HUD_TOP = 14 * TILE;

export const PLAYER_RADIUS = 9;
export const PLAYER_SPEED = 110;
export const SPRINT_MULTIPLIER = 1.8;
export const SPRINT_DURATION = 3;
export const SPRINT_COOLDOWN = 10;

export const GUARD_SPEED = 55;
export const GUARD_PAUSE = 1;
/** Guards walk this much faster for every alert level. */
export const GUARD_ALERT_SPEEDUP = 0.3;
/** A guard this close to Molly sees her, whichever way the guard faces. */
export const CATCH_RADIUS = 16;

/** Seconds of being watched before Molly is spotted. */
export const SPOT_TIME = 0.8;
/** How fast suspicion drains, per second, while nobody watches. */
export const SUSPICION_DECAY = 0.5;
/** Seconds after being spotted before the next detection can build. */
export const GRACE_TIME = 2.5;
/** The third detection ends the run. */
export const MAX_ALERT = 3;
export const TIME_LIMIT = 120;

export const ESCAPE_POINTS = 1000;
export const TIME_BONUS_PER_SECOND = 5;
export const STEALTH_BONUS_PER_LEVEL = 250;
export const SHARD_POINTS = 200;
const PICKUP_RADIUS = 16;
const MESSAGE_TIME = 2;

/**
 * The level, one character per tile: `#` wall, `.` floor, `S` start,
 * `X` exit, `C` the data cartridge and `D` an optional data shard.
 */
export const LEVEL = [
  '#########################',
  '#S..#.........#.........#',
  '#...#.........#.......D.#',
  '#...#...###...#..###....#',
  '#.......#C#......###....#',
  '#...#...#.#...#..###....#',
  '#####...#.#####.........#',
  '#.......................#',
  '#.......................#',
  '#...######..####..#######',
  '#...#....#..#.....#.....#',
  '#...#.D..#..#.....#..D..#',
  '#X..#.........#.........#',
  '#########################',
];

export interface Point {
  x: number;
  y: number;
}

export interface Guard extends Point {
  /** Patrol route in pixels; the guard walks it in order and loops. */
  route: Point[];
  next: number;
  wait: number;
  facing: number;
}

export interface Camera extends Point {
  /** Sweeps between these angles (radians) and back, once per period. */
  from: number;
  to: number;
  period: number;
  facing: number;
}

export interface Watcher extends Point {
  facing: number;
  range: number;
  halfAngle: number;
}

export interface Input {
  dx: number;
  dy: number;
}

export type Outcome = 'escaped' | 'caught' | 'timeout';

export interface MollysRunState {
  walls: boolean[][];
  exit: Point;
  player: Point;
  cartridge: Point | null;
  shards: Point[];
  guards: Guard[];
  cameras: Camera[];
  hasCartridge: boolean;
  shardsTaken: number;
  alert: number;
  suspicion: number;
  grace: number;
  /** Whether anyone could see Molly on the last step. */
  seen: boolean;
  sprintLeft: number;
  sprintCooldown: number;
  elapsed: number;
  message: string;
  messageTime: number;
  phase: 'briefing' | 'playing' | 'over';
  outcome: Outcome | null;
  score: number;
  /** Whether this run's score has gone to the score board. */
  recorded: boolean;
}

export const GUARD_VIEW = { range: 140, halfAngle: (35 * Math.PI) / 180 };
export const CAMERA_VIEW = { range: 170, halfAngle: (22 * Math.PI) / 180 };

/** The centre of a tile, in pixels. */
export function tileCenter(col: number, row: number): Point {
  return { x: col * TILE + TILE / 2, y: row * TILE + TILE / 2 };
}

function findTiles(char: string): Point[] {
  const found: Point[] = [];
  LEVEL.forEach((line, row) => {
    [...line].forEach((c, col) => {
      if (c === char) found.push(tileCenter(col, row));
    });
  });
  return found;
}

function guard(route: [number, number][]): Guard {
  const points = route.map(([col, row]) => tileCenter(col, row));
  const [first, second] = points;
  return {
    ...first,
    route: points,
    next: 1,
    wait: 0,
    facing: Math.atan2(second.y - first.y, second.x - first.x),
  };
}

function camera(col: number, row: number, fromDeg: number, toDeg: number, period: number) {
  const from = (fromDeg * Math.PI) / 180;
  return { ...tileCenter(col, row), from, to: (toDeg * Math.PI) / 180, period, facing: from };
}

export function createState(): MollysRunState {
  return {
    walls: LEVEL.map((line) => [...line].map((c) => c === '#')),
    exit: findTiles('X')[0],
    player: findTiles('S')[0],
    cartridge: findTiles('C')[0],
    shards: findTiles('D'),
    guards: [
      // Walks the long corridor, end to end.
      guard([
        [2, 7],
        [22, 7],
      ]),
      // Circles the pillar in the east room.
      guard([
        [16, 2],
        [20, 2],
        [20, 6],
        [16, 6],
      ]),
      // Paces the south-east room.
      guard([
        [20, 10],
        [20, 12],
        [23, 12],
        [23, 10],
      ]),
    ],
    cameras: [
      // Sweeps the corridor outside the vault.
      camera(13, 8, 160, 250, 6),
      // Sweeps the south rooms.
      camera(11, 10, 60, 160, 5),
    ],
    hasCartridge: false,
    shardsTaken: 0,
    alert: 0,
    suspicion: 0,
    grace: 0,
    seen: false,
    sprintLeft: 0,
    sprintCooldown: 0,
    elapsed: 0,
    message: '',
    messageTime: 0,
    phase: 'briefing',
    outcome: null,
    score: 0,
    recorded: false,
  };
}

export function isWall(state: MollysRunState, x: number, y: number): boolean {
  const col = Math.floor(x / TILE);
  const row = Math.floor(y / TILE);
  return state.walls[row]?.[col] ?? true;
}

const RAY_STEP = 2;

/** How far a ray travels from (x, y) at `angle` before a wall or `range` stops it. */
export function castRay(
  state: MollysRunState,
  x: number,
  y: number,
  angle: number,
  range: number,
): number {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let d = RAY_STEP; d < range; d += RAY_STEP) {
    if (isWall(state, x + cos * d, y + sin * d)) return d;
  }
  return range;
}

/** True when no wall stands between the two points. */
export function hasLineOfSight(state: MollysRunState, a: Point, b: Point): boolean {
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  return castRay(state, a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x), distance) >= distance;
}

function angleBetween(a: number, b: number): number {
  const diff = Math.abs(a - b) % (Math.PI * 2);
  return diff > Math.PI ? Math.PI * 2 - diff : diff;
}

/** True when the point is inside the watcher's cone and no wall blocks the view. */
export function canSee(state: MollysRunState, watcher: Watcher, target: Point): boolean {
  const distance = Math.hypot(target.x - watcher.x, target.y - watcher.y);
  if (distance > watcher.range) return false;
  const angle = Math.atan2(target.y - watcher.y, target.x - watcher.x);
  if (distance > 0 && angleBetween(angle, watcher.facing) > watcher.halfAngle) return false;
  return hasLineOfSight(state, watcher, target);
}

export function watchers(state: MollysRunState): Watcher[] {
  return [
    ...state.guards.map((g) => ({ x: g.x, y: g.y, facing: g.facing, ...GUARD_VIEW })),
    ...state.cameras.map((c) => ({ x: c.x, y: c.y, facing: c.facing, ...CAMERA_VIEW })),
  ];
}

/** Leaves the briefing screen and starts the clock. */
export function begin(state: MollysRunState): void {
  if (state.phase === 'briefing') state.phase = 'playing';
}

/** Fires the reflex sprint augmentation. Returns false while it is running or cooling down. */
export function activateSprint(state: MollysRunState): boolean {
  if (state.phase !== 'playing' || state.sprintLeft > 0 || state.sprintCooldown > 0) return false;
  state.sprintLeft = SPRINT_DURATION;
  return true;
}

export function playerSpeed(state: MollysRunState): number {
  return state.sprintLeft > 0 ? PLAYER_SPEED * SPRINT_MULTIPLIER : PLAYER_SPEED;
}

function blocked(state: MollysRunState, x: number, y: number): boolean {
  const r = PLAYER_RADIUS;
  return (
    isWall(state, x - r, y - r) ||
    isWall(state, x + r, y - r) ||
    isWall(state, x - r, y + r) ||
    isWall(state, x + r, y + r)
  );
}

/** Moves Molly one pixel at a time on each axis, stopping at walls. */
export function movePlayer(state: MollysRunState, input: Input, dt: number): void {
  const length = Math.hypot(input.dx, input.dy);
  if (length === 0) return;
  const distance = playerSpeed(state) * dt;
  const moves = [
    { axis: 'x' as const, amount: (input.dx / length) * distance },
    { axis: 'y' as const, amount: (input.dy / length) * distance },
  ];
  for (const { axis, amount } of moves) {
    let left = Math.abs(amount);
    const sign = Math.sign(amount);
    while (left > 0) {
      const part = Math.min(1, left);
      const next = { ...state.player, [axis]: state.player[axis] + sign * part };
      if (blocked(state, next.x, next.y)) break;
      state.player = next;
      left -= part;
    }
  }
}

export function moveGuard(g: Guard, speed: number, dt: number): void {
  let travel = speed * dt;
  while (travel > 0) {
    if (g.wait > 0) {
      const waited = Math.min(g.wait, travel / speed);
      g.wait -= waited;
      travel -= waited * speed;
      continue;
    }
    const target = g.route[g.next];
    const dx = target.x - g.x;
    const dy = target.y - g.y;
    const distance = Math.hypot(dx, dy);
    if (distance > 0) g.facing = Math.atan2(dy, dx);
    if (travel < distance) {
      g.x += (dx / distance) * travel;
      g.y += (dy / distance) * travel;
      return;
    }
    g.x = target.x;
    g.y = target.y;
    travel -= distance;
    g.next = (g.next + 1) % g.route.length;
    g.wait = GUARD_PAUSE;
  }
}

/** Where a camera points `time` seconds into the run: it sweeps there and back each period. */
export function cameraFacing(cam: Camera, time: number): number {
  const phase = (time / cam.period) % 1;
  const sweep = phase < 0.5 ? phase * 2 : 2 - phase * 2;
  return cam.from + (cam.to - cam.from) * sweep;
}

/** Final score for a finished run. Only an escape scores. */
export function scoreFor(state: MollysRunState): number {
  if (state.outcome !== 'escaped') return 0;
  const timeBonus = Math.floor(Math.max(0, TIME_LIMIT - state.elapsed)) * TIME_BONUS_PER_SECOND;
  const stealthBonus = Math.max(0, MAX_ALERT - 1 - state.alert) * STEALTH_BONUS_PER_LEVEL;
  return ESCAPE_POINTS + timeBonus + stealthBonus + state.shardsTaken * SHARD_POINTS;
}

/**
 * Hands a finished run's score to `record`, once. Returns false while the run
 * is going on, or when its score was already reported.
 */
export function reportScore(state: MollysRunState, record: (score: number) => void): boolean {
  if (state.phase !== 'over' || state.recorded) return false;
  record(state.score);
  state.recorded = true;
  return true;
}

/** A fresh run that skips the briefing, for playing again. */
export function restart(): MollysRunState {
  const state = createState();
  begin(state);
  return state;
}

function say(state: MollysRunState, message: string) {
  state.message = message;
  state.messageTime = MESSAGE_TIME;
}

function finish(state: MollysRunState, outcome: Outcome) {
  state.phase = 'over';
  state.outcome = outcome;
  state.score = scoreFor(state);
}

/** Advances the run by `dt` seconds with Molly moving in the input's direction. */
export function step(state: MollysRunState, input: Input, dt: number): void {
  if (state.phase !== 'playing') return;
  state.elapsed += dt;
  state.messageTime = Math.max(0, state.messageTime - dt);

  if (state.sprintLeft > 0) {
    state.sprintLeft = Math.max(0, state.sprintLeft - dt);
    if (state.sprintLeft === 0) state.sprintCooldown = SPRINT_COOLDOWN;
  } else {
    state.sprintCooldown = Math.max(0, state.sprintCooldown - dt);
  }

  movePlayer(state, input, dt);
  const guardSpeed = GUARD_SPEED * (1 + GUARD_ALERT_SPEEDUP * state.alert);
  for (const g of state.guards) moveGuard(g, guardSpeed, dt);
  for (const cam of state.cameras) cam.facing = cameraFacing(cam, state.elapsed);

  const { player } = state;
  const near = (p: Point) => Math.hypot(p.x - player.x, p.y - player.y) <= PICKUP_RADIUS;
  if (state.cartridge && near(state.cartridge)) {
    state.cartridge = null;
    state.hasCartridge = true;
    say(state, 'Cartridge secured. Get to the exit!');
  }
  const shards = state.shards.filter((s) => !near(s));
  if (shards.length < state.shards.length) {
    state.shardsTaken += state.shards.length - shards.length;
    state.shards = shards;
    say(state, `Data shard +${SHARD_POINTS}`);
  }

  const touched = state.guards.some(
    (g) => Math.hypot(g.x - player.x, g.y - player.y) <= CATCH_RADIUS,
  );
  state.seen = touched || watchers(state).some((w) => canSee(state, w, player));
  if (state.grace > 0) {
    state.grace = Math.max(0, state.grace - dt);
  } else if (touched) {
    state.suspicion = 1;
  } else if (state.seen) {
    state.suspicion = Math.min(1, state.suspicion + dt / SPOT_TIME);
  } else {
    state.suspicion = Math.max(0, state.suspicion - dt * SUSPICION_DECAY);
  }
  if (state.suspicion >= 1) {
    state.alert += 1;
    state.suspicion = 0;
    state.grace = GRACE_TIME;
    if (state.alert >= MAX_ALERT) {
      finish(state, 'caught');
      return;
    }
    say(state, `Spotted! Alert ${state.alert}/${MAX_ALERT}`);
  }

  const exitTile = (p: Point) => `${Math.floor(p.x / TILE)},${Math.floor(p.y / TILE)}`;
  if (exitTile(player) === exitTile(state.exit)) {
    if (state.hasCartridge) {
      finish(state, 'escaped');
      return;
    }
    if (state.messageTime === 0) say(state, 'The exit is useless without the cartridge.');
  }

  if (state.elapsed >= TIME_LIMIT) finish(state, 'timeout');
}

const CONE_RAYS = 24;

function drawCone(ctx: CanvasRenderingContext2D, state: MollysRunState, w: Watcher) {
  ctx.beginPath();
  ctx.moveTo(w.x, w.y);
  for (let i = 0; i <= CONE_RAYS; i++) {
    const angle = w.facing - w.halfAngle + (2 * w.halfAngle * i) / CONE_RAYS;
    const d = castRay(state, w.x, w.y, angle, w.range);
    ctx.lineTo(w.x + Math.cos(angle) * d, w.y + Math.sin(angle) * d);
  }
  ctx.closePath();
  const seesPlayer = canSee(state, w, state.player);
  ctx.fillStyle = seesPlayer ? theme.colors.danger : theme.colors.accent;
  ctx.globalAlpha = seesPlayer ? 0.4 : 0.16;
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawCentered(ctx: CanvasRenderingContext2D, lines: string[], top: number) {
  ctx.textAlign = 'center';
  lines.forEach((line, i) => ctx.fillText(line, WIDTH / 2, top + i * 26));
}

function draw(ctx: CanvasRenderingContext2D, state: MollysRunState) {
  const { colors } = theme;

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.fillStyle = colors.surface;
  state.walls.forEach((line, row) =>
    line.forEach((wall, col) => {
      if (wall) ctx.fillRect(col * TILE, row * TILE, TILE, TILE);
    }),
  );

  ctx.strokeStyle = state.hasCartridge ? colors.data : colors.muted;
  ctx.lineWidth = 2;
  ctx.strokeRect(state.exit.x - TILE / 2 + 3, state.exit.y - TILE / 2 + 3, TILE - 6, TILE - 6);
  ctx.fillStyle = ctx.strokeStyle;
  ctx.font = canvasFont('small', 'bold');
  ctx.textAlign = 'center';
  ctx.fillText('EXIT', state.exit.x, state.exit.y + 5);

  for (const w of watchers(state)) drawCone(ctx, state, w);

  if (state.cartridge) {
    ctx.fillStyle = colors.warning;
    ctx.fillRect(state.cartridge.x - 8, state.cartridge.y - 6, 16, 12);
    ctx.fillStyle = colors.background;
    ctx.fillRect(state.cartridge.x - 4, state.cartridge.y - 2, 8, 4);
  }
  ctx.fillStyle = colors.data;
  for (const s of state.shards) {
    ctx.beginPath();
    ctx.moveTo(s.x, s.y - 7);
    ctx.lineTo(s.x + 6, s.y);
    ctx.lineTo(s.x, s.y + 7);
    ctx.lineTo(s.x - 6, s.y);
    ctx.closePath();
    ctx.fill();
  }

  for (const cam of state.cameras) {
    ctx.fillStyle = colors.muted;
    ctx.beginPath();
    ctx.arc(cam.x, cam.y, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const g of state.guards) {
    ctx.fillStyle = colors.stripeA;
    ctx.beginPath();
    ctx.arc(g.x, g.y, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = colors.text;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(g.x, g.y);
    ctx.lineTo(g.x + Math.cos(g.facing) * 14, g.y + Math.sin(g.facing) * 14);
    ctx.stroke();
  }

  const { player } = state;
  ctx.fillStyle = state.sprintLeft > 0 ? colors.accent : colors.text;
  ctx.globalAlpha = state.grace > 0 ? 0.6 : 1;
  ctx.beginPath();
  ctx.arc(player.x, player.y, PLAYER_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  if (state.hasCartridge) {
    ctx.fillStyle = colors.warning;
    ctx.fillRect(player.x - 4, player.y - 3, 8, 6);
  }
  if (state.suspicion > 0) {
    // The suspicion meter: when it fills, Molly is spotted.
    ctx.fillStyle = colors.surface;
    ctx.fillRect(player.x - 14, player.y - 22, 28, 5);
    ctx.fillStyle = colors.danger;
    ctx.fillRect(player.x - 14, player.y - 22, 28 * state.suspicion, 5);
  }

  // HUD.
  ctx.fillStyle = colors.surface;
  ctx.fillRect(0, HUD_TOP, WIDTH, HEIGHT - HUD_TOP);
  ctx.font = canvasFont('small', 'bold');
  ctx.textAlign = 'left';
  ctx.fillStyle = state.alert > 0 ? colors.danger : colors.text;
  ctx.fillText(`Alert ${state.alert}/${MAX_ALERT}`, 12, HUD_TOP + 21);
  ctx.fillStyle = colors.text;
  ctx.fillText(`Time ${Math.ceil(TIME_LIMIT - state.elapsed)}`, 110, HUD_TOP + 21);
  ctx.fillText(state.hasCartridge ? 'Cartridge: got it' : 'Cartridge: find it', 200, HUD_TOP + 21);
  ctx.fillText(`Shards ${state.shardsTaken}`, 360, HUD_TOP + 21);
  const sprint =
    state.sprintLeft > 0
      ? `Sprint ${state.sprintLeft.toFixed(1)}s`
      : state.sprintCooldown > 0
        ? `Sprint in ${Math.ceil(state.sprintCooldown)}s`
        : 'Sprint ready';
  ctx.fillStyle =
    state.sprintLeft === 0 && state.sprintCooldown === 0 ? colors.accent : colors.muted;
  ctx.fillText(sprint, 460, HUD_TOP + 21);
  ctx.fillStyle = colors.muted;
  ctx.textAlign = 'right';
  ctx.fillText('Move: arrows/WASD  Sprint: Shift/Space', WIDTH - 12, HUD_TOP + 44);
  if (state.messageTime > 0) {
    ctx.textAlign = 'left';
    ctx.fillStyle = colors.accent;
    ctx.fillText(state.message, 12, HUD_TOP + 44);
  }

  if (state.phase === 'playing') return;
  ctx.fillStyle = colors.background;
  ctx.globalAlpha = 0.88;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.globalAlpha = 1;
  ctx.fillStyle = colors.accent;
  ctx.font = canvasFont('title', 'bold');
  if (state.phase === 'briefing') {
    drawCentered(ctx, ["Molly's Run"], 110);
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('small');
    drawCentered(
      ctx,
      [
        'Steal the data cartridge from the vault and reach the exit, unseen.',
        'Move with the arrow keys or WASD.',
        'Shift or Space fires your reflex sprint: 3 seconds fast, then 10 to recharge.',
        'Stay out of the guards’ and cameras’ vision cones. Walls block their view.',
        'Linger in a cone and you are spotted. Three alerts and you are caught.',
        'Score: escape fast, stay unseen, and grab the optional data shards.',
      ],
      170,
    );
    ctx.fillStyle = colors.accent;
    ctx.font = canvasFont('body', 'bold');
    drawCentered(ctx, ['Press Enter or click to start'], 360);
    return;
  }
  const headline = {
    escaped: `Clean getaway! You scored ${state.score}`,
    caught: 'Caught! Security has you.',
    timeout: 'Out of time! The building locked down.',
  }[state.outcome ?? 'caught'];
  drawCentered(ctx, [headline], HEIGHT / 2 - 20);
  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('body');
  drawCentered(ctx, ['Press Enter or click to run it again'], HEIGHT / 2 + 24);
}

const KEYS: Record<string, keyof typeof DIRECTIONS> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};
const DIRECTIONS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;

/**
 * Turns the movement keys held down (by `KeyboardEvent.code`) into an input.
 * A direction counts once while any of its keys is held, so letting go of W
 * keeps Molly moving up while ArrowUp is still down.
 */
export function heldInput(keys: Iterable<string>): Input {
  const directions = new Set<keyof typeof DIRECTIONS>();
  for (const key of keys) {
    const direction = KEYS[key];
    if (direction) directions.add(direction);
  }
  const input = { dx: 0, dy: 0 };
  for (const direction of directions) {
    input.dx += DIRECTIONS[direction][0];
    input.dy += DIRECTIONS[direction][1];
  }
  return input;
}

export const mollysRun: CarnivalGame = {
  id: 'mollys-run',
  name: "Molly's Run",
  description: 'Sneak past guards and cameras, steal the data cartridge and get out unseen.',

  start(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;

    let state = createState();
    const held = new Set<string>();

    const advance = () => {
      if (state.phase === 'briefing') begin(state);
      else if (state.phase === 'over') state = restart();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (KEYS[event.code]) {
        held.add(event.code);
        event.preventDefault();
      } else if (event.code === 'Enter') {
        advance();
        event.preventDefault();
      } else if (event.code === 'Space' || event.key === 'Shift') {
        if (state.phase === 'playing') activateSprint(state);
        else advance();
        event.preventDefault();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      held.delete(event.code);
    };
    const onBlur = () => held.clear();
    const onDown = () => advance();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    canvas.addEventListener('pointerdown', onDown);

    let frame = 0;
    let last = performance.now();
    const loop = (time: number) => {
      // Cap the step so a background tab doesn't teleport everything.
      const dt = Math.min((time - last) / 1000, 0.05);
      last = time;
      step(state, heldInput(held), dt);
      reportScore(state, (score) => recordScore(mollysRun.id, score));
      draw(ctx, state);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      canvas.removeEventListener('pointerdown', onDown);
    };
  },
};

export default mollysRun;
