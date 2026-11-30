import { canvasFont, recordScore, theme, type CarnivalGame } from '../../carnival';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

export const CORE = { x: WIDTH / 2, y: 230, radius: 30 } as const;
export const MAX_INTEGRITY = 100;
export const MAX_PROCESSING = 100;
/** Processing regained per second. */
export const PROCESSING_REGEN = 12;
/** Points for every whole second the connection survives. */
export const POINTS_PER_SECOND = 2;
/** Enemies appear on this circle around the core, just outside the canvas. */
export const SPAWN_DISTANCE = 480;

export type Ability = 'pierce' | 'pulse' | 'shield';
export type EnemyKind = 'drone' | 'swarm' | 'breaker';

export const ABILITIES: Record<
  Ability,
  { name: string; key: string; cost: number; cooldown: number; summary: string }
> = {
  pierce: { name: 'Pierce', key: '1', cost: 15, cooldown: 0.25, summary: '2 damage, one threat' },
  pulse: { name: 'Pulse', key: '2', cost: 35, cooldown: 1, summary: '1 damage in an area' },
  shield: { name: 'Shield', key: '3', cost: 50, cooldown: 8, summary: 'blocks hits for 3 s' },
};
export const ABILITY_ORDER: readonly Ability[] = ['pierce', 'pulse', 'shield'];
export const PIERCE_DAMAGE = 2;
/** How far outside a threat's edge a Pierce can still lock on. */
export const PIERCE_REACH = 12;
export const PULSE_RADIUS = 80;
export const PULSE_DAMAGE = 1;
export const SHIELD_DURATION = 3;

export const ENEMIES: Record<
  EnemyKind,
  { name: string; hp: number; speed: number; radius: number; damage: number; points: number }
> = {
  drone: { name: 'Drone', hp: 1, speed: 90, radius: 12, damage: 10, points: 10 },
  swarm: { name: 'Swarm', hp: 1, speed: 45, radius: 8, damage: 5, points: 5 },
  breaker: { name: 'Breaker', hp: 4, speed: 30, radius: 20, damage: 30, points: 30 },
};
export const SWARM_SIZE = 4;
const SWARM_SPREAD = 0.08;

export interface Enemy {
  kind: EnemyKind;
  x: number;
  y: number;
  hp: number;
}

export interface Effect {
  kind: 'beam' | 'pulse' | 'impact';
  x: number;
  y: number;
  age: number;
}

export interface BlackIceState {
  phase: 'ready' | 'playing' | 'over';
  enemies: Enemy[];
  effects: Effect[];
  integrity: number;
  processing: number;
  cooldowns: Record<Ability, number>;
  /** Seconds of shield left; 0 when the shield is down. */
  shield: number;
  selected: Ability;
  /** Seconds survived so far. */
  elapsed: number;
  /** Seconds until the next wave appears. */
  nextSpawn: number;
  kills: number;
  killPoints: number;
  /** Whether this run's final score has been handed out by `takeFinalScore`. */
  scoreTaken: boolean;
}

export function createState(): BlackIceState {
  return {
    phase: 'ready',
    enemies: [],
    effects: [],
    integrity: MAX_INTEGRITY,
    processing: MAX_PROCESSING,
    cooldowns: { pierce: 0, pulse: 0, shield: 0 },
    shield: 0,
    selected: 'pierce',
    elapsed: 0,
    nextSpawn: 1,
    kills: 0,
    killPoints: 0,
    scoreTaken: false,
  };
}

/** Starts the run from the briefing screen. */
export function begin(state: BlackIceState): void {
  if (state.phase === 'ready') state.phase = 'playing';
}

export function score(state: BlackIceState): number {
  return Math.floor(state.elapsed) * POINTS_PER_SECOND + state.killPoints;
}

/** The final score, once per finished run; undefined while playing or after it was taken. */
export function takeFinalScore(state: BlackIceState): number | undefined {
  if (state.phase !== 'over' || state.scoreTaken) return undefined;
  state.scoreTaken = true;
  return score(state);
}

/** Waves come faster the longer the run lasts, down to one every 0.5 s. */
export function spawnInterval(elapsed: number): number {
  return Math.max(0.5, 1.6 - elapsed * 0.02);
}

/** Drones from the start, swarms after 10 s, breakers after 20 s. `roll` is in [0, 1). */
export function chooseKind(elapsed: number, roll: number): EnemyKind {
  if (elapsed >= 20 && roll < 0.2) return 'breaker';
  if (elapsed >= 10 && roll < 0.5) return 'swarm';
  return 'drone';
}

function enemyAt(kind: EnemyKind, angle: number): Enemy {
  return {
    kind,
    x: CORE.x + Math.cos(angle) * SPAWN_DISTANCE,
    y: CORE.y + Math.sin(angle) * SPAWN_DISTANCE,
    hp: ENEMIES[kind].hp,
  };
}

/** Adds one wave: a single drone or breaker, or a swarm of four. */
export function spawnWave(state: BlackIceState, rng: () => number): void {
  const kind = chooseKind(state.elapsed, rng());
  const angle = rng() * Math.PI * 2;
  if (kind === 'swarm') {
    for (let i = 0; i < SWARM_SIZE; i++) {
      const offset = (i - (SWARM_SIZE - 1) / 2) * SWARM_SPREAD;
      state.enemies.push(enemyAt(kind, angle + offset));
    }
  } else {
    state.enemies.push(enemyAt(kind, angle));
  }
}

export function distanceToCore(enemy: Enemy): number {
  return Math.hypot(enemy.x - CORE.x, enemy.y - CORE.y);
}

function damage(state: BlackIceState, enemy: Enemy, amount: number): void {
  enemy.hp -= amount;
  if (enemy.hp <= 0) {
    state.kills += 1;
    state.killPoints += ENEMIES[enemy.kind].points;
  }
}

function removeDestroyed(state: BlackIceState): void {
  state.enemies = state.enemies.filter((e) => e.hp > 0);
}

/** The threat a Pierce aimed at (x, y) locks on to, if any. */
export function pierceTarget(state: BlackIceState, x: number, y: number): Enemy | undefined {
  let best: Enemy | undefined;
  let bestDistance = Infinity;
  for (const enemy of state.enemies) {
    const distance = Math.hypot(enemy.x - x, enemy.y - y);
    if (distance <= ENEMIES[enemy.kind].radius + PIERCE_REACH && distance < bestDistance) {
      best = enemy;
      bestDistance = distance;
    }
  }
  return best;
}

export function canDeploy(state: BlackIceState, ability: Ability): boolean {
  return (
    state.phase === 'playing' &&
    state.cooldowns[ability] <= 0 &&
    state.processing >= ABILITIES[ability].cost
  );
}

/**
 * Deploys an ability at (x, y). Shield ignores the point. A Pierce with no
 * threat under it does nothing and costs nothing. Returns false if nothing
 * was deployed.
 */
export function deploy(state: BlackIceState, ability: Ability, x: number, y: number): boolean {
  if (!canDeploy(state, ability)) return false;

  if (ability === 'pierce') {
    const target = pierceTarget(state, x, y);
    if (!target) return false;
    state.effects.push({ kind: 'beam', x: target.x, y: target.y, age: 0 });
    damage(state, target, PIERCE_DAMAGE);
  } else if (ability === 'pulse') {
    state.effects.push({ kind: 'pulse', x, y, age: 0 });
    for (const enemy of state.enemies) {
      if (Math.hypot(enemy.x - x, enemy.y - y) <= PULSE_RADIUS + ENEMIES[enemy.kind].radius) {
        damage(state, enemy, PULSE_DAMAGE);
      }
    }
  } else {
    state.shield = SHIELD_DURATION;
  }

  removeDestroyed(state);
  state.processing -= ABILITIES[ability].cost;
  state.cooldowns[ability] = ABILITIES[ability].cooldown;
  return true;
}

const EFFECT_LIFE = 0.35;

/** Seconds into a step at which a threat `distance` from the core touches it. */
export function impactTime(distance: number, contact: number, speed: number): number {
  return Math.max(0, distance - contact) / speed;
}

/** Whether a shield with `shieldLeft` seconds at the start of a step is still up `time` seconds in. */
export function shieldedAt(shieldLeft: number, time: number): boolean {
  return shieldLeft - time > 0;
}

/** Advances the run by `dt` seconds. `rng` returns numbers in [0, 1). */
export function step(state: BlackIceState, dt: number, rng: () => number = Math.random): void {
  for (const effect of state.effects) effect.age += dt;
  state.effects = state.effects.filter((e) => e.age < EFFECT_LIFE);
  if (state.phase !== 'playing') return;

  state.elapsed += dt;
  state.processing = Math.min(MAX_PROCESSING, state.processing + PROCESSING_REGEN * dt);
  for (const ability of ABILITY_ORDER) {
    state.cooldowns[ability] = Math.max(0, state.cooldowns[ability] - dt);
  }
  // Seconds of shield left when this step began. Threats reach the core
  // partway through a step, so each impact checks the shield at its own instant.
  const shieldAtStart = state.shield;
  state.shield = Math.max(0, state.shield - dt);

  state.nextSpawn -= dt;
  while (state.nextSpawn <= 0) {
    spawnWave(state, rng);
    state.nextSpawn += spawnInterval(state.elapsed);
  }

  const remaining: Enemy[] = [];
  for (const enemy of state.enemies) {
    const { speed, radius, damage: hit } = ENEMIES[enemy.kind];
    const distance = distanceToCore(enemy);
    const move = Math.min(speed * dt, distance);
    if (distance > 0) {
      enemy.x += ((CORE.x - enemy.x) / distance) * move;
      enemy.y += ((CORE.y - enemy.y) / distance) * move;
    }
    const contact = CORE.radius + radius;
    if (distanceToCore(enemy) <= contact) {
      // A shielded impact breaks the threat without harm, but scores nothing.
      if (!shieldedAt(shieldAtStart, impactTime(distance, contact, speed))) {
        state.integrity = Math.max(0, state.integrity - hit);
      }
      state.effects.push({ kind: 'impact', x: enemy.x, y: enemy.y, age: 0 });
    } else {
      remaining.push(enemy);
    }
  }
  state.enemies = remaining;

  if (state.integrity <= 0) state.phase = 'over';
}

export interface Button {
  ability: Ability;
  x: number;
  y: number;
  width: number;
  height: number;
}

const BUTTON_WIDTH = 170;
const BUTTON_HEIGHT = 48;
const BUTTON_GAP = 16;

export const BUTTONS: readonly Button[] = ABILITY_ORDER.map((ability, i) => ({
  ability,
  x: (WIDTH - (BUTTON_WIDTH * 3 + BUTTON_GAP * 2)) / 2 + i * (BUTTON_WIDTH + BUTTON_GAP),
  y: HEIGHT - BUTTON_HEIGHT - 12,
  width: BUTTON_WIDTH,
  height: BUTTON_HEIGHT,
}));

export function buttonAt(x: number, y: number): Button | undefined {
  return BUTTONS.find((b) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height);
}

const { colors } = theme;
const ENEMY_COLORS: Record<EnemyKind, string> = {
  drone: colors.danger,
  swarm: colors.muted,
  breaker: colors.accent,
};

function polygon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, sides: number) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI * 2) / sides;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawEnemyShape(ctx: CanvasRenderingContext2D, kind: EnemyKind, x: number, y: number) {
  const r = ENEMIES[kind].radius;
  ctx.fillStyle = ENEMY_COLORS[kind];
  if (kind === 'drone') polygon(ctx, x, y, r, 3);
  else if (kind === 'swarm') polygon(ctx, x, y, r, 4);
  else polygon(ctx, x, y, r, 6);
  ctx.fill();
}

function drawBar(
  ctx: CanvasRenderingContext2D,
  label: string,
  value: number,
  max: number,
  x: number,
  color: string,
) {
  const width = 220;
  ctx.fillStyle = colors.surface;
  ctx.fillRect(x, 30, width, 14);
  ctx.fillStyle = color;
  ctx.fillRect(x, 30, (width * value) / max, 14);
  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('small', 'bold');
  ctx.textAlign = 'left';
  ctx.fillText(`${label} ${Math.floor(value)}/${max}`, x, 22);
}

function drawBriefing(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = colors.background;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  ctx.fillStyle = colors.accent;
  ctx.font = canvasFont('title', 'bold');
  ctx.fillText('Black ICE', WIDTH / 2, 70);
  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('body');
  ctx.fillText(
    'Keep the neural connection alive. ICE constructs close in from every side.',
    WIDTH / 2,
    105,
  );

  ctx.textAlign = 'left';
  (Object.keys(ENEMIES) as EnemyKind[]).forEach((kind, i) => {
    const y = 150 + i * 36;
    const { name, hp, damage } = ENEMIES[kind];
    drawEnemyShape(ctx, kind, 200, y - 6);
    ctx.fillStyle = colors.text;
    const advice = {
      drone: 'fast: Pierce it',
      swarm: 'packs of 4: Pulse them',
      breaker: 'slow, tough: Pierce twice or Shield',
    }[kind];
    ctx.fillText(`${name}: ${hp} HP, ${damage} damage, ${advice}`, 230, y);
  });

  ABILITY_ORDER.forEach((ability, i) => {
    const y = 280 + i * 30;
    const { name, key, cost, summary } = ABILITIES[ability];
    ctx.fillStyle = colors.accent;
    ctx.fillText(`[${key}] ${name}`, 200, y);
    ctx.fillStyle = colors.text;
    ctx.fillText(`${cost} processing, ${summary}`, 330, y);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = colors.muted;
  ctx.fillText(
    'Pick an ability with 1, 2, 3 or the buttons, then click or tap to deploy it.',
    WIDTH / 2,
    390,
  );
  ctx.fillText('Space raises the Shield at once.', WIDTH / 2, 414);
  ctx.fillStyle = colors.accent;
  ctx.font = canvasFont('body', 'bold');
  ctx.fillText('Click, tap or press Enter to jack in', WIDTH / 2, 456);
}

function draw(ctx: CanvasRenderingContext2D, state: BlackIceState) {
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Grid rings around the core.
  ctx.strokeStyle = colors.surface;
  ctx.lineWidth = 1;
  for (let r = 80; r < SPAWN_DISTANCE; r += 80) {
    ctx.beginPath();
    ctx.arc(CORE.x, CORE.y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (const enemy of state.enemies) {
    drawEnemyShape(ctx, enemy.kind, enemy.x, enemy.y);
    if (ENEMIES[enemy.kind].hp > 1) {
      ctx.fillStyle = colors.text;
      ctx.font = canvasFont('small', 'bold');
      ctx.textAlign = 'center';
      ctx.fillText(String(enemy.hp), enemy.x, enemy.y + 5);
    }
  }

  for (const effect of state.effects) {
    ctx.globalAlpha = 1 - effect.age / EFFECT_LIFE;
    ctx.lineWidth = 3;
    if (effect.kind === 'beam') {
      ctx.strokeStyle = colors.accent;
      ctx.beginPath();
      ctx.moveTo(CORE.x, CORE.y);
      ctx.lineTo(effect.x, effect.y);
      ctx.stroke();
    } else if (effect.kind === 'pulse') {
      ctx.strokeStyle = colors.accent;
      ctx.beginPath();
      ctx.arc(effect.x, effect.y, PULSE_RADIUS * (0.4 + effect.age / EFFECT_LIFE), 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = colors.danger;
      ctx.beginPath();
      ctx.arc(effect.x, effect.y, 10 + effect.age * 60, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // The neural connection.
  ctx.fillStyle = colors.water;
  ctx.beginPath();
  ctx.arc(CORE.x, CORE.y, CORE.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = colors.background;
  ctx.beginPath();
  ctx.arc(CORE.x, CORE.y, CORE.radius * 0.45, 0, Math.PI * 2);
  ctx.fill();
  if (state.shield > 0) {
    ctx.strokeStyle = colors.water;
    ctx.lineWidth = 4;
    ctx.globalAlpha = 0.4 + 0.6 * (state.shield / SHIELD_DURATION);
    ctx.beginPath();
    ctx.arc(CORE.x, CORE.y, CORE.radius + 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  drawBar(ctx, 'Integrity', state.integrity, MAX_INTEGRITY, 16, colors.danger);
  drawBar(ctx, 'Processing', state.processing, MAX_PROCESSING, WIDTH - 236, colors.water);
  ctx.fillStyle = colors.text;
  ctx.font = canvasFont('body', 'bold');
  ctx.textAlign = 'center';
  ctx.fillText(`Score ${score(state)}`, WIDTH / 2, 26);
  ctx.font = canvasFont('small');
  ctx.fillStyle = colors.muted;
  ctx.fillText(
    `${Math.floor(state.elapsed)} s survived, ${state.kills} threats destroyed`,
    WIDTH / 2,
    46,
  );

  for (const button of BUTTONS) {
    const { name, key, cost } = ABILITIES[button.ability];
    const ready = canDeploy(state, button.ability);
    ctx.fillStyle = colors.surface;
    ctx.fillRect(button.x, button.y, button.width, button.height);
    const cooldown = state.cooldowns[button.ability] / ABILITIES[button.ability].cooldown;
    if (cooldown > 0) {
      ctx.fillStyle = colors.background;
      ctx.fillRect(button.x, button.y, button.width * cooldown, button.height);
    }
    if (state.selected === button.ability) {
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 3;
      ctx.strokeRect(button.x, button.y, button.width, button.height);
    }
    ctx.fillStyle = ready ? colors.text : colors.muted;
    ctx.font = canvasFont('body', 'bold');
    ctx.textAlign = 'center';
    ctx.fillText(`[${key}] ${name}`, button.x + button.width / 2, button.y + 21);
    ctx.font = canvasFont('small');
    ctx.fillText(
      state.processing < cost ? `needs ${cost} processing` : `${cost} processing`,
      button.x + button.width / 2,
      button.y + 40,
    );
  }

  if (state.phase === 'ready') drawBriefing(ctx);

  if (state.phase === 'over') {
    ctx.fillStyle = colors.background;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = colors.danger;
    ctx.font = canvasFont('title', 'bold');
    ctx.fillText('Connection flatlined', WIDTH / 2, HEIGHT / 2 - 30);
    ctx.fillStyle = colors.text;
    ctx.font = canvasFont('body');
    ctx.fillText(
      `Score ${score(state)}: ${Math.floor(state.elapsed)} s survived, ${state.kills} threats destroyed`,
      WIDTH / 2,
      HEIGHT / 2 + 10,
    );
    ctx.fillText('Click, tap or press Enter to run again', WIDTH / 2, HEIGHT / 2 + 45);
  }
}

const KEY_ABILITIES: Record<string, Ability> = { '1': 'pierce', '2': 'pulse', '3': 'shield' };

export const blackIce: CarnivalGame = {
  id: 'black-ice',
  name: 'Black ICE',
  description:
    'Defend a neural connection from closing ICE constructs with Pierce, Pulse and Shield.',

  start(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;

    let state = createState();

    const restartOrBegin = (): boolean => {
      if (state.phase === 'ready') {
        begin(state);
        return true;
      }
      if (state.phase === 'over') {
        state = createState();
        begin(state);
        return true;
      }
      return false;
    };

    const onDown = (event: PointerEvent) => {
      if (restartOrBegin()) return;
      const rect = canvas.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
      const y = ((event.clientY - rect.top) / rect.height) * HEIGHT;
      const button = buttonAt(x, y);
      if (button) {
        state.selected = button.ability;
        if (button.ability === 'shield') deploy(state, 'shield', x, y);
        return;
      }
      deploy(state, state.selected, x, y);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        restartOrBegin();
        return;
      }
      if (event.key === ' ') {
        event.preventDefault();
        deploy(state, 'shield', CORE.x, CORE.y);
        return;
      }
      const ability = KEY_ABILITIES[event.key];
      if (!ability || state.phase !== 'playing') return;
      state.selected = ability;
      if (ability === 'shield') deploy(state, 'shield', CORE.x, CORE.y);
    };
    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);

    let frame = 0;
    let last = performance.now();
    const loop = (time: number) => {
      // Cap the step so a background tab doesn't teleport everything.
      const dt = Math.min((time - last) / 1000, 0.05);
      last = time;
      step(state, dt);
      const final = takeFinalScore(state);
      if (final !== undefined) recordScore(blackIce.id, final);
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

export default blackIce;
