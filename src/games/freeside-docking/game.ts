import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

/** Physics runs in fixed steps of this many seconds, whatever the frame rate. */
export const PHYSICS_STEP = 1 / 240;
/** Radians per second while a rotate control is held. */
export const ROTATE_SPEED = 2.4;
/** Pixels per second squared while thrusting. */
export const THRUST_ACCEL = 60;
/** Fuel units burned per second of thrust. */
export const FUEL_BURN = 10;
/** Seconds each port allows before the round ends. */
export const TIME_LIMIT = 90;

export const NOSE_LENGTH = 14;
export const HULL_RADIUS = 10;
export const STATION_RADIUS = 30;
/** Half the width of the docking mouth: the nose touches it within this lateral offset. */
export const MOUTH_HALF_WIDTH = 16;
const CONTACT_DEPTH = 10;
const BOUNDS_MARGIN = 20;

/** A safe dock keeps every reading within these. */
export const TOLERANCE = {
  /** Pixels between the nose and the port's centre line. */
  offset: 6,
  /** Radians between the shuttle's heading and the port's axis (8 degrees). */
  angle: (8 * Math.PI) / 180,
  /** Pixels per second, relative to the moving docking mouth. */
  speed: 20,
} as const;

/** A point that sits still, or swings back and forth on a sine wave. */
export interface Motion {
  x: number;
  y: number;
  ampX?: number;
  ampY?: number;
  /** Seconds for one full swing. Without it the point sits still. */
  period?: number;
}

export interface PortSpec {
  motion: Motion;
  /** Direction the docking mouth faces at the start, in radians (0 is right, canvas y is down). */
  facing: number;
  /** Radians per second the station turns. */
  spin: number;
}

export interface ObstacleSpec {
  motion: Motion;
  radius: number;
}

export interface Level {
  name: string;
  shuttle: { x: number; y: number; heading: number };
  port: PortSpec;
  obstacles: ObstacleSpec[];
  fuel: number;
}

export const LEVELS: readonly Level[] = [
  {
    name: 'Still port',
    shuttle: { x: 140, y: 250, heading: 0 },
    port: { motion: { x: 620, y: 250 }, facing: Math.PI, spin: 0 },
    obstacles: [],
    fuel: 100,
  },
  {
    name: 'Debris field',
    shuttle: { x: 160, y: 340, heading: -Math.PI / 2 },
    port: { motion: { x: 600, y: 130 }, facing: Math.PI / 2, spin: 0 },
    obstacles: [
      { motion: { x: 380, y: 250 }, radius: 34 },
      { motion: { x: 600, y: 320 }, radius: 22 },
    ],
    fuel: 100,
  },
  {
    name: 'Drifting port',
    shuttle: { x: 140, y: 250, heading: 0 },
    port: { motion: { x: 640, y: 240, ampY: 80, period: 14 }, facing: Math.PI, spin: 0 },
    obstacles: [{ motion: { x: 400, y: 120, ampY: 50, period: 9 }, radius: 26 }],
    fuel: 110,
  },
  {
    name: 'Turning port',
    shuttle: { x: 140, y: 300, heading: 0 },
    port: { motion: { x: 580, y: 230 }, facing: (5 * Math.PI) / 6, spin: 0.12 },
    obstacles: [
      { motion: { x: 360, y: 150, ampX: 60, period: 11 }, radius: 24 },
      { motion: { x: 380, y: 360 }, radius: 28 },
    ],
    fuel: 120,
  },
];

export interface Input {
  left: boolean;
  right: boolean;
  thrust: boolean;
}

export const NO_INPUT: Input = { left: false, right: false, thrust: false };

export interface Shuttle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Radians, 0 points right, canvas y is down. */
  heading: number;
}

export interface DockScore {
  fuel: number;
  precision: number;
  time: number;
  total: number;
}

export type Outcome = 'complete' | 'unsafe-dock' | 'station' | 'debris' | 'lost' | 'timeout';

export interface FreesideState {
  levels: readonly Level[];
  levelIndex: number;
  shuttle: Shuttle;
  fuel: number;
  /** Seconds flown on this port. */
  time: number;
  /** Frame time not yet simulated, always under one physics step. */
  pending: number;
  thrusting: boolean;
  score: number;
  phase: 'flying' | 'docked' | 'over';
  outcome: Outcome | null;
  /** The last dock's score, or the readings that made the last contact unsafe. */
  lastDock: DockScore | null;
  failed: DockCheck | null;
  scoreReported: boolean;
}

function loadLevel(state: FreesideState, index: number): void {
  const level = state.levels[index];
  state.levelIndex = index;
  state.shuttle = { ...level.shuttle, vx: 0, vy: 0 };
  state.fuel = level.fuel;
  state.time = 0;
  state.pending = 0;
  state.thrusting = false;
  state.phase = 'flying';
}

export function createState(levels: readonly Level[] = LEVELS): FreesideState {
  const state: FreesideState = {
    levels,
    levelIndex: 0,
    shuttle: { x: 0, y: 0, vx: 0, vy: 0, heading: 0 },
    fuel: 0,
    time: 0,
    pending: 0,
    thrusting: false,
    score: 0,
    phase: 'flying',
    outcome: null,
    lastDock: null,
    failed: null,
    scoreReported: false,
  };
  loadLevel(state, 0);
  return state;
}

/** The difference between two angles, from -PI to PI. */
export function angleDiff(a: number, b: number): number {
  const d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) return d - Math.PI * 2;
  if (d < -Math.PI) return d + Math.PI * 2;
  return d;
}

export function motionAt(motion: Motion, t: number) {
  if (!motion.period) return { x: motion.x, y: motion.y, vx: 0, vy: 0 };
  const w = (Math.PI * 2) / motion.period;
  const ampX = motion.ampX ?? 0;
  const ampY = motion.ampY ?? 0;
  return {
    x: motion.x + ampX * Math.sin(w * t),
    y: motion.y + ampY * Math.sin(w * t),
    vx: ampX * w * Math.cos(w * t),
    vy: ampY * w * Math.cos(w * t),
  };
}

/** Where the station and its docking mouth are at time `t`, and how fast the mouth moves. */
export function portAt(port: PortSpec, t: number) {
  const centre = motionAt(port.motion, t);
  const facing = port.facing + port.spin * t;
  const rx = Math.cos(facing) * STATION_RADIUS;
  const ry = Math.sin(facing) * STATION_RADIUS;
  return {
    x: centre.x,
    y: centre.y,
    facing,
    dockX: centre.x + rx,
    dockY: centre.y + ry,
    // The mouth moves with the station and sweeps round as it spins.
    dockVx: centre.vx - port.spin * ry,
    dockVy: centre.vy + port.spin * rx,
  };
}

export function noseOf(shuttle: Shuttle) {
  return {
    x: shuttle.x + Math.cos(shuttle.heading) * NOSE_LENGTH,
    y: shuttle.y + Math.sin(shuttle.heading) * NOSE_LENGTH,
  };
}

export interface DockReading {
  /** Pixels from the nose to the mouth, along the port's axis; positive is in front. */
  range: number;
  /** Pixels from the nose to the port's centre line. */
  offset: number;
  /** Radians between the heading and the way the port wants the shuttle to point. */
  angle: number;
  /** Pixels per second, relative to the docking mouth. */
  speed: number;
}

/** What the docking computer shows: how far the shuttle is from a safe dock right now. */
export function readDock(shuttle: Shuttle, port: PortSpec, t: number): DockReading {
  const p = portAt(port, t);
  const nose = noseOf(shuttle);
  const ux = Math.cos(p.facing);
  const uy = Math.sin(p.facing);
  const dx = nose.x - p.dockX;
  const dy = nose.y - p.dockY;
  return {
    range: dx * ux + dy * uy,
    offset: Math.abs(-dx * uy + dy * ux),
    angle: Math.abs(angleDiff(shuttle.heading, p.facing + Math.PI)),
    speed: Math.hypot(shuttle.vx - p.dockVx, shuttle.vy - p.dockVy),
  };
}

export interface DockCheck {
  offset: boolean;
  angle: boolean;
  speed: boolean;
}

export function checkDock(reading: DockReading): DockCheck {
  return {
    offset: reading.offset <= TOLERANCE.offset,
    angle: reading.angle <= TOLERANCE.angle,
    speed: reading.speed <= TOLERANCE.speed,
  };
}

/**
 * Up to 100 points each for fuel left, precision and time. Precision loses
 * points for each reading in proportion to how much of its tolerance it used.
 */
export function scoreDock(
  fuelLeft: number,
  fuelMax: number,
  reading: DockReading,
  time: number,
): DockScore {
  const used = (value: number, limit: number) => Math.min(Math.max(value / limit, 0), 1);
  const error =
    (used(reading.offset, TOLERANCE.offset) +
      used(reading.angle, TOLERANCE.angle) +
      used(reading.speed, TOLERANCE.speed)) /
    3;
  const fuel = Math.round((100 * Math.max(fuelLeft, 0)) / fuelMax);
  const precision = Math.round(100 * (1 - error));
  const timePoints = Math.round(100 * Math.max(0, 1 - time / TIME_LIMIT));
  return { fuel, precision, time: timePoints, total: fuel + precision + timePoints };
}

function end(state: FreesideState, outcome: Outcome): void {
  state.phase = 'over';
  state.outcome = outcome;
  state.thrusting = false;
}

/** One fixed physics step: steer, burn, move, then check for contact. */
function physicsStep(state: FreesideState, input: Input): void {
  const level = state.levels[state.levelIndex];
  const ship = state.shuttle;
  const h = PHYSICS_STEP;

  ship.heading += ((input.right ? 1 : 0) - (input.left ? 1 : 0)) * ROTATE_SPEED * h;

  state.thrusting = input.thrust && state.fuel > 0;
  if (state.thrusting) {
    const burn = Math.min(state.fuel, FUEL_BURN * h);
    // The last drop of fuel gives only as much push as it lasts.
    const accel = THRUST_ACCEL * (burn / (FUEL_BURN * h));
    ship.vx += Math.cos(ship.heading) * accel * h;
    ship.vy += Math.sin(ship.heading) * accel * h;
    state.fuel = Math.max(0, state.fuel - burn);
  }

  ship.x += ship.vx * h;
  ship.y += ship.vy * h;
  state.time += h;

  const reading = readDock(ship, level.port, state.time);
  if (reading.range <= 0 && reading.range > -CONTACT_DEPTH && reading.offset <= MOUTH_HALF_WIDTH) {
    const check = checkDock(reading);
    if (check.offset && check.angle && check.speed) {
      const dock = scoreDock(state.fuel, level.fuel, reading, state.time);
      state.lastDock = dock;
      state.score += dock.total;
      state.thrusting = false;
      if (state.levelIndex === state.levels.length - 1) end(state, 'complete');
      else state.phase = 'docked';
    } else {
      state.failed = check;
      end(state, 'unsafe-dock');
    }
    return;
  }

  const port = portAt(level.port, state.time);
  if (Math.hypot(ship.x - port.x, ship.y - port.y) < STATION_RADIUS + HULL_RADIUS) {
    end(state, 'station');
    return;
  }
  for (const obstacle of level.obstacles) {
    const at = motionAt(obstacle.motion, state.time);
    if (Math.hypot(ship.x - at.x, ship.y - at.y) < obstacle.radius + HULL_RADIUS) {
      end(state, 'debris');
      return;
    }
  }
  if (
    ship.x < -BOUNDS_MARGIN ||
    ship.x > WIDTH + BOUNDS_MARGIN ||
    ship.y < -BOUNDS_MARGIN ||
    ship.y > HEIGHT + BOUNDS_MARGIN
  ) {
    end(state, 'lost');
    return;
  }
  if (state.time >= TIME_LIMIT) end(state, 'timeout');
}

/**
 * Advances the game by `dt` seconds of frame time. The physics always runs in
 * steps of PHYSICS_STEP, carrying any remainder to the next frame, so the
 * flight is the same at 30 or 144 frames a second.
 */
export function step(state: FreesideState, dt: number, input: Input): void {
  if (state.phase !== 'flying') return;
  state.pending += dt;
  // The small allowance stops rounding from dropping a step at an exact boundary.
  while (state.pending >= PHYSICS_STEP - 1e-9 && state.phase === 'flying') {
    state.pending -= PHYSICS_STEP;
    physicsStep(state, input);
  }
  if (state.pending < 0 || state.phase !== 'flying') state.pending = 0;
}

/** Moves on from a docked port to the next one. Returns false when there is nothing to move on to. */
export function nextPort(state: FreesideState): boolean {
  if (state.phase !== 'docked') return false;
  loadLevel(state, state.levelIndex + 1);
  return true;
}

/** The round's final score, once: null before the round ends and after it has been taken. */
export function takeFinalScore(state: FreesideState): number | null {
  if (state.phase !== 'over' || state.scoreReported) return null;
  state.scoreReported = true;
  return state.score;
}

export type Button = 'left' | 'right' | 'thrust';

export const BUTTONS: Record<
  Button,
  { x: number; y: number; w: number; h: number; label: string }
> = {
  left: { x: 16, y: HEIGHT - 76, w: 76, h: 60, label: '↺' },
  right: { x: 104, y: HEIGHT - 76, w: 76, h: 60, label: '↻' },
  thrust: { x: WIDTH - 156, y: HEIGHT - 76, w: 140, h: 60, label: 'THRUST' },
};

/** The on-screen button under a point on the canvas, if any. */
export function buttonAt(x: number, y: number): Button | null {
  for (const [name, b] of Object.entries(BUTTONS) as [Button, (typeof BUTTONS)[Button]][]) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return name;
  }
  return null;
}

const OUTCOME_TEXT: Record<Outcome, string> = {
  complete: 'Every port docked!',
  'unsafe-dock': 'Unsafe docking',
  station: 'You hit the station',
  debris: 'You hit debris',
  lost: 'You drifted out of range',
  timeout: 'Out of time',
};

// Fixed star field, so the backdrop doesn't flicker between frames.
const STARS = Array.from({ length: 70 }, (_, i) => ({
  x: (i * 173 + 37) % WIDTH,
  y: (i * 97 + 11) % HEIGHT,
  r: i % 5 === 0 ? 1.6 : 0.9,
}));

function draw(ctx: CanvasRenderingContext2D, state: FreesideState, held: Input) {
  const { colors } = theme;
  const level = state.levels[state.levelIndex];
  const ship = state.shuttle;
  const port = portAt(level.port, state.time);
  const reading = readDock(ship, level.port, state.time);
  const check = checkDock(reading);

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = colors.muted;
  for (const star of STARS) {
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.lineWidth = 2;

  // Approach guide: the line the nose should follow into the mouth.
  const ux = Math.cos(port.facing);
  const uy = Math.sin(port.facing);
  ctx.strokeStyle = colors.muted;
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.moveTo(port.dockX, port.dockY);
  ctx.lineTo(port.dockX + ux * 260, port.dockY + uy * 260);
  ctx.stroke();
  ctx.setLineDash([]);

  // Station hull and docking mouth.
  ctx.strokeStyle = colors.text;
  ctx.beginPath();
  ctx.arc(port.x, port.y, STATION_RADIUS, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(port.x - ux * STATION_RADIUS, port.y - uy * STATION_RADIUS);
  ctx.lineTo(port.x - ux * (STATION_RADIUS + 22), port.y - uy * (STATION_RADIUS + 22));
  ctx.moveTo(port.x - uy * (STATION_RADIUS + 18), port.y + ux * (STATION_RADIUS + 18));
  ctx.lineTo(port.x + uy * (STATION_RADIUS + 18), port.y - ux * (STATION_RADIUS + 18));
  ctx.stroke();
  // The mouth: its full width in accent, the safe part in water.
  ctx.lineWidth = 4;
  ctx.strokeStyle = colors.accent;
  ctx.beginPath();
  ctx.moveTo(port.dockX - uy * MOUTH_HALF_WIDTH, port.dockY + ux * MOUTH_HALF_WIDTH);
  ctx.lineTo(port.dockX + uy * MOUTH_HALF_WIDTH, port.dockY - ux * MOUTH_HALF_WIDTH);
  ctx.stroke();
  ctx.strokeStyle = colors.water;
  ctx.beginPath();
  ctx.moveTo(port.dockX - uy * TOLERANCE.offset, port.dockY + ux * TOLERANCE.offset);
  ctx.lineTo(port.dockX + uy * TOLERANCE.offset, port.dockY - ux * TOLERANCE.offset);
  ctx.stroke();
  ctx.lineWidth = 2;

  // Debris.
  ctx.strokeStyle = colors.danger;
  for (const obstacle of level.obstacles) {
    const at = motionAt(obstacle.motion, state.time);
    ctx.beginPath();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const r = obstacle.radius * (i % 2 === 0 ? 1 : 0.78);
      ctx[i === 0 ? 'moveTo' : 'lineTo'](at.x + Math.cos(a) * r, at.y + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.stroke();
  }

  // Shuttle.
  ctx.save();
  ctx.translate(ship.x, ship.y);
  ctx.rotate(ship.heading);
  ctx.strokeStyle = state.outcome && state.outcome !== 'complete' ? colors.danger : colors.text;
  ctx.beginPath();
  ctx.moveTo(NOSE_LENGTH, 0);
  ctx.lineTo(-HULL_RADIUS, -HULL_RADIUS * 0.8);
  ctx.lineTo(-HULL_RADIUS * 0.5, 0);
  ctx.lineTo(-HULL_RADIUS, HULL_RADIUS * 0.8);
  ctx.closePath();
  ctx.stroke();
  if (state.thrusting) {
    ctx.strokeStyle = colors.accent;
    ctx.beginPath();
    ctx.moveTo(-HULL_RADIUS * 0.6, -4);
    ctx.lineTo(-HULL_RADIUS - 10 - Math.random() * 6, 0);
    ctx.lineTo(-HULL_RADIUS * 0.6, 4);
    ctx.stroke();
  }
  ctx.restore();

  // Velocity relative to the mouth, as an arrow from the shuttle.
  const relVx = ship.vx - port.dockVx;
  const relVy = ship.vy - port.dockVy;
  ctx.strokeStyle = check.speed ? colors.water : colors.danger;
  ctx.beginPath();
  ctx.moveTo(ship.x, ship.y);
  ctx.lineTo(ship.x + relVx * 0.6, ship.y + relVy * 0.6);
  ctx.stroke();

  // Top bar: level, score, fuel and time.
  ctx.font = canvasFont('small', 'bold');
  ctx.fillStyle = colors.text;
  ctx.textAlign = 'left';
  ctx.fillText(`Port ${state.levelIndex + 1}/${state.levels.length}: ${level.name}`, 16, 24);
  ctx.fillText(`Score ${state.score}`, 16, 44);
  ctx.textAlign = 'right';
  ctx.fillText(`Time ${Math.ceil(Math.max(0, TIME_LIMIT - state.time))}s`, WIDTH - 16, 24);
  ctx.fillText('Fuel', WIDTH - 136, 44);
  ctx.strokeStyle = colors.muted;
  ctx.lineWidth = 1;
  ctx.strokeRect(WIDTH - 126, 34, 110, 12);
  ctx.fillStyle = state.fuel / level.fuel < 0.2 ? colors.danger : colors.accent;
  ctx.fillRect(WIDTH - 126, 34, (110 * state.fuel) / level.fuel, 12);

  // Docking computer: each reading against its limit.
  const rows: [string, string, boolean][] = [
    ['Offset', `${reading.offset.toFixed(1)} / ${TOLERANCE.offset} px`, check.offset],
    [
      'Angle',
      `${((reading.angle * 180) / Math.PI).toFixed(1)} / ${Math.round((TOLERANCE.angle * 180) / Math.PI)}°`,
      check.angle,
    ],
    ['Speed', `${reading.speed.toFixed(1)} / ${TOLERANCE.speed} px/s`, check.speed],
  ];
  ctx.textAlign = 'left';
  ctx.fillStyle = colors.muted;
  ctx.fillText(`Docking  range ${Math.max(0, reading.range).toFixed(0)} px`, WIDTH / 2 - 110, 24);
  rows.forEach(([label, value, ok], i) => {
    ctx.fillStyle = ok ? colors.water : colors.danger;
    ctx.fillText(`${ok ? 'OK ' : 'NO '} ${label} ${value}`, WIDTH / 2 - 110, 44 + i * 18);
  });

  // Touch buttons, and the keys that do the same.
  ctx.font = canvasFont('body', 'bold');
  ctx.textAlign = 'center';
  for (const [name, b] of Object.entries(BUTTONS) as [Button, (typeof BUTTONS)[Button]][]) {
    ctx.globalAlpha = held[name] ? 0.9 : 0.45;
    ctx.fillStyle = colors.surface;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = colors.muted;
    ctx.strokeRect(b.x, b.y, b.w, b.h);
    ctx.fillStyle = colors.text;
    ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 6);
  }
  ctx.globalAlpha = 1;
  ctx.font = canvasFont('small');
  ctx.fillStyle = colors.muted;
  ctx.fillText('← → or A D: rotate', WIDTH / 2, HEIGHT - 44);
  ctx.fillText('↑ or W: thrust. Touch: hold the buttons', WIDTH / 2, HEIGHT - 24);

  if (state.phase !== 'flying') {
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.font = canvasFont('title', 'bold');
    ctx.fillStyle = state.outcome && state.outcome !== 'complete' ? colors.danger : colors.accent;
    ctx.fillText(
      state.phase === 'docked' ? 'Docked!' : OUTCOME_TEXT[state.outcome ?? 'complete'],
      WIDTH / 2,
      HEIGHT / 2 - 50,
    );
    ctx.font = canvasFont('body');
    ctx.fillStyle = colors.text;
    let detail = '';
    if (state.outcome === 'unsafe-dock' && state.failed) {
      const too = [
        !state.failed.offset && 'off centre',
        !state.failed.angle && 'at an angle',
        !state.failed.speed && 'too fast',
      ].filter(Boolean);
      detail = `You came in ${too.join(', ')}.`;
    } else if (state.phase === 'docked' || state.outcome === 'complete') {
      const d = state.lastDock;
      if (d) detail = `+${d.total}: fuel ${d.fuel}, precision ${d.precision}, time ${d.time}`;
    }
    ctx.fillText(detail, WIDTH / 2, HEIGHT / 2 - 10);
    ctx.font = canvasFont('body', 'bold');
    ctx.fillText(`Score ${state.score}`, WIDTH / 2, HEIGHT / 2 + 24);
    ctx.font = canvasFont('body');
    ctx.fillStyle = colors.muted;
    ctx.fillText(
      state.phase === 'docked'
        ? 'Press Space or tap for the next port'
        : 'Press Space or tap to fly again',
      WIDTH / 2,
      HEIGHT / 2 + 60,
    );
  }
}

/** Keyboard controls by `KeyboardEvent.code`, so each physical key is held on its own. */
export const KEYS: Record<string, Button> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'thrust',
  KeyW: 'thrust',
};

/** The controls the held keys press: an action stays on while any of its keys is held. */
export function keyboardInput(held: ReadonlySet<string>): Input {
  const input: Input = { ...NO_INPUT };
  for (const code of held) {
    const button = KEYS[code];
    if (button) input[button] = true;
  }
  return input;
}

export const freesideDocking: CarnivalGame = {
  id: 'freeside-docking',
  name: 'Freeside Docking',
  description: 'Pilot a shuttle into orbital docking ports: slow, straight and centred, or crash.',

  start(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const touchAction = canvas.style.touchAction;
    canvas.style.touchAction = 'none';

    let state = createState();
    const heldKeys = new Set<string>();
    const pointers = new Map<number, Button>();
    const input = (): Input => {
      const keys = keyboardInput(heldKeys);
      const held = [...pointers.values()];
      return {
        left: keys.left || held.includes('left'),
        right: keys.right || held.includes('right'),
        thrust: keys.thrust || held.includes('thrust'),
      };
    };

    const advance = () => {
      if (state.phase === 'docked') nextPort(state);
      else if (state.phase === 'over') state = createState();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key === ' ' || key === 'enter') {
        event.preventDefault();
        if (!event.repeat) advance();
      } else if (KEYS[event.code]) {
        event.preventDefault();
        heldKeys.add(event.code);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => heldKeys.delete(event.code);
    const onBlur = () => {
      heldKeys.clear();
      pointers.clear();
    };

    const toCanvas = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((event.clientX - rect.left) / rect.width) * WIDTH,
        y: ((event.clientY - rect.top) / rect.height) * HEIGHT,
      };
    };
    const onPointerDown = (event: PointerEvent) => {
      event.preventDefault();
      if (state.phase !== 'flying') {
        advance();
        return;
      }
      const { x, y } = toCanvas(event);
      const button = buttonAt(x, y);
      if (button) {
        pointers.set(event.pointerId, button);
        canvas.setPointerCapture?.(event.pointerId);
      }
    };
    const onPointerUp = (event: PointerEvent) => pointers.delete(event.pointerId);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);

    let frame = 0;
    let last = performance.now();
    const loop = (time: number) => {
      // Cap the step so a background tab doesn't teleport the shuttle.
      const dt = Math.min(Math.max((time - last) / 1000, 0), 0.05);
      last = time;
      const held = input();
      step(state, dt, held);
      const finalScore = takeFinalScore(state);
      if (finalScore !== null) recordScore(freesideDocking.id, finalScore);
      draw(ctx, state, held);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.style.touchAction = touchAction;
      heldKeys.clear();
      pointers.clear();
    };
  },
};

export default freesideDocking;
