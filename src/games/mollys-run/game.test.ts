import { describe, expect, it } from 'vitest';
import {
  CATCH_RADIUS,
  ESCAPE_POINTS,
  GRACE_TIME,
  GUARD_PAUSE,
  GUARD_SPEED,
  GUARD_VIEW,
  LEVEL,
  MAX_ALERT,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  SHARD_POINTS,
  SPOT_TIME,
  SPRINT_COOLDOWN,
  SPRINT_DURATION,
  SPRINT_MULTIPLIER,
  STEALTH_BONUS_PER_LEVEL,
  TILE,
  TIME_BONUS_PER_SECOND,
  TIME_LIMIT,
  activateSprint,
  begin,
  cameraFacing,
  canSee,
  createState,
  hasLineOfSight,
  heldInput,
  isWall,
  moveGuard,
  movePlayer,
  playerSpeed,
  reportScore,
  restart,
  scoreFor,
  step,
  tileCenter,
  type Guard,
  type MollysRunState,
  type Point,
} from './game';

const still = { dx: 0, dy: 0 };
const DT = 1 / 60;

/** A run with nobody watching, so each test adds only the watchers it needs. */
function emptyRun(): MollysRunState {
  const state = restart();
  state.guards = [];
  state.cameras = [];
  return state;
}

/** A guard that stands on one spot, looking one way. */
function sentry(at: Point, facing: number): Guard {
  return { ...at, route: [at, at], next: 1, wait: 0, facing };
}

function run(state: MollysRunState, seconds: number, input = still, onStep = () => {}) {
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    step(state, input, DT);
    onStep();
  }
}

/**
 * Walks from tile to tile in straight lines; a number waits that many seconds.
 * `onStep` runs after every step, moving or waiting.
 */
function walk(state: MollysRunState, route: ([number, number] | number)[], onStep = () => {}) {
  for (const leg of route) {
    if (typeof leg === 'number') {
      run(state, leg, still, onStep);
      continue;
    }
    const target = tileCenter(...leg);
    while (state.phase === 'playing') {
      const dx = target.x - state.player.x;
      const dy = target.y - state.player.y;
      if (Math.hypot(dx, dy) <= 1) break;
      const input = {
        dx: Math.abs(dx) > 1 ? Math.sign(dx) : 0,
        dy: Math.abs(dy) > 1 ? Math.sign(dy) : 0,
      };
      step(state, input, DT);
      onStep();
    }
  }
}

describe("Molly's Run", () => {
  describe('the level', () => {
    it('is a closed rectangle with one start, one exit and one cartridge', () => {
      for (const line of LEVEL) expect(line).toHaveLength(LEVEL[0].length);
      expect(LEVEL[0]).toMatch(/^#+$/);
      expect(LEVEL[LEVEL.length - 1]).toMatch(/^#+$/);
      for (const line of LEVEL) expect(line).toMatch(/^#.*#$/);
      const text = LEVEL.join('');
      for (const char of ['S', 'X', 'C']) expect(text.split(char)).toHaveLength(2);
      expect(LEVEL.length * TILE).toBeLessThanOrEqual(500);
    });

    it('starts on the briefing, and nothing moves until the run begins', () => {
      const state = createState();
      expect(state.phase).toBe('briefing');
      const guard = { x: state.guards[0].x, y: state.guards[0].y };
      step(state, { dx: 1, dy: 0 }, 1);
      expect(state.elapsed).toBe(0);
      expect({ x: state.guards[0].x, y: state.guards[0].y }).toEqual(guard);
      begin(state);
      expect(state.phase).toBe('playing');
    });
  });

  describe('walls', () => {
    it('stop Molly', () => {
      const state = emptyRun();
      run(state, 2, { dx: -1, dy: -1 });
      // Pressed into the start room's corner, she stops at the walls.
      expect(state.player.x).toBeGreaterThanOrEqual(TILE + PLAYER_RADIUS);
      expect(state.player.x).toBeLessThan(TILE + PLAYER_RADIUS + 1);
      expect(state.player.y).toBeGreaterThanOrEqual(TILE + PLAYER_RADIUS);
      expect(state.player.y).toBeLessThan(TILE + PLAYER_RADIUS + 1);
      run(state, 2, { dx: 1, dy: 0 });
      // The wall at column 4 stops her inside the start room.
      expect(state.player.x).toBeLessThanOrEqual(4 * TILE - PLAYER_RADIUS);
      expect(state.player.x).toBeGreaterThan(4 * TILE - PLAYER_RADIUS - 1);
    });

    it('never let Molly overlap one, wherever she pushes', () => {
      const state = emptyRun();
      const inputs = [
        { dx: 0, dy: 1 },
        { dx: 1, dy: 1 },
        { dx: 1, dy: -1 },
        { dx: -1, dy: 1 },
      ];
      for (const input of inputs) {
        for (let i = 0; i < 300; i++) {
          movePlayer(state, input, DT);
          const { x, y } = state.player;
          for (const [cx, cy] of [
            [x - PLAYER_RADIUS, y - PLAYER_RADIUS],
            [x + PLAYER_RADIUS, y + PLAYER_RADIUS],
            [x - PLAYER_RADIUS, y + PLAYER_RADIUS],
            [x + PLAYER_RADIUS, y - PLAYER_RADIUS],
          ]) {
            expect(isWall(state, cx, cy)).toBe(false);
          }
        }
      }
    });

    it('block a watcher’s line of sight', () => {
      const state = emptyRun();
      // Column 4 is wall between these two tiles.
      expect(hasLineOfSight(state, tileCenter(2, 1), tileCenter(6, 1))).toBe(false);
      expect(hasLineOfSight(state, tileCenter(2, 7), tileCenter(6, 7))).toBe(true);
      const watcher = { ...tileCenter(3, 1), facing: 0, ...GUARD_VIEW };
      expect(canSee(state, watcher, tileCenter(5, 1))).toBe(false);
    });
  });

  describe('vision', () => {
    const state = emptyRun();
    const watcher = { ...tileCenter(5, 7), facing: 0, ...GUARD_VIEW };

    it('sees what is in front, in range and in the cone', () => {
      expect(canSee(state, watcher, tileCenter(8, 7))).toBe(true);
    });

    it('misses what is behind, too far or outside the cone', () => {
      expect(canSee(state, watcher, tileCenter(3, 7))).toBe(false);
      expect(canSee(state, watcher, tileCenter(5 + 5, 7))).toBe(false);
      expect(canSee(state, watcher, tileCenter(6, 8))).toBe(false);
    });
  });

  describe('guards and cameras', () => {
    it('guards walk their route, pause at each end and loop', () => {
      const guard: Guard = sentry(tileCenter(2, 7), 0);
      guard.route = [tileCenter(2, 7), tileCenter(4, 7)];
      const leg = (2 * TILE) / GUARD_SPEED;
      moveGuard(guard, GUARD_SPEED, leg);
      expect(guard.x).toBeCloseTo(tileCenter(4, 7).x);
      expect(guard.wait).toBeCloseTo(GUARD_PAUSE);
      moveGuard(guard, GUARD_SPEED, GUARD_PAUSE);
      expect(guard.x).toBeCloseTo(tileCenter(4, 7).x);
      expect(guard.facing).toBe(0);
      moveGuard(guard, GUARD_SPEED, leg / 2);
      expect(guard.x).toBeCloseTo(tileCenter(3, 7).x);
      expect(guard.facing).toBeCloseTo(Math.PI);
    });

    it('move the same way every run', () => {
      const a = restart();
      const b = restart();
      run(a, 7);
      run(b, 7);
      expect(a.guards.map(({ x, y, facing }) => [x, y, facing])).toEqual(
        b.guards.map(({ x, y, facing }) => [x, y, facing]),
      );
      expect(a.cameras.map((c) => c.facing)).toEqual(b.cameras.map((c) => c.facing));
    });

    it('cameras sweep there and back once per period', () => {
      const cam = { x: 0, y: 0, from: 0, to: 1, period: 4, facing: 0 };
      expect(cameraFacing(cam, 0)).toBe(0);
      expect(cameraFacing(cam, 1)).toBeCloseTo(0.5);
      expect(cameraFacing(cam, 2)).toBeCloseTo(1);
      expect(cameraFacing(cam, 3)).toBeCloseTo(0.5);
      expect(cameraFacing(cam, 4)).toBeCloseTo(0);
    });
  });

  describe('detection and alerts', () => {
    function watched() {
      const state = emptyRun();
      state.player = tileCenter(8, 7);
      state.guards = [sentry(tileCenter(5, 7), 0)];
      return state;
    }

    it('fills suspicion while watched and spots Molly once it is full', () => {
      const state = watched();
      run(state, SPOT_TIME / 2);
      expect(state.seen).toBe(true);
      expect(state.suspicion).toBeCloseTo(0.5, 1);
      expect(state.alert).toBe(0);
      run(state, SPOT_TIME / 2 + DT);
      expect(state.alert).toBe(1);
      expect(state.suspicion).toBe(0);
      expect(state.grace).toBeGreaterThan(0);
    });

    it('drains suspicion once Molly is out of sight', () => {
      const state = watched();
      run(state, SPOT_TIME / 2);
      state.player = tileCenter(2, 1);
      run(state, 0.2);
      expect(state.seen).toBe(false);
      expect(state.suspicion).toBeLessThan(0.45);
    });

    it('spots Molly at once when a guard bumps into her, even from behind', () => {
      const state = emptyRun();
      state.player = tileCenter(8, 7);
      state.guards = [sentry({ x: state.player.x + CATCH_RADIUS - 2, y: state.player.y }, 0)];
      step(state, still, DT);
      expect(state.alert).toBe(1);
    });

    it('gives a grace period before the next detection can build', () => {
      const state = watched();
      run(state, SPOT_TIME + DT);
      expect(state.alert).toBe(1);
      run(state, GRACE_TIME - 0.1);
      expect(state.alert).toBe(1);
      expect(state.suspicion).toBe(0);
    });

    it('makes guards faster with every alert', () => {
      const calm = restart();
      const alerted = restart();
      alerted.alert = 2;
      step(calm, still, 0.5);
      step(alerted, still, 0.5);
      const moved = (s: MollysRunState) => Math.abs(s.guards[0].x - tileCenter(2, 7).x);
      expect(moved(alerted)).toBeGreaterThan(moved(calm));
    });

    it('ends the run as caught on the last alert, scoring nothing', () => {
      const state = watched();
      state.alert = MAX_ALERT - 1;
      state.hasCartridge = true;
      run(state, SPOT_TIME + DT);
      expect(state.phase).toBe('over');
      expect(state.outcome).toBe('caught');
      expect(state.score).toBe(0);
    });
  });

  describe('the objective', () => {
    it('picks up the cartridge when Molly reaches it', () => {
      const state = emptyRun();
      const cartridge = state.cartridge!;
      state.player = { x: cartridge.x, y: cartridge.y + TILE };
      run(state, 0.5, { dx: 0, dy: -1 });
      expect(state.hasCartridge).toBe(true);
      expect(state.cartridge).toBeNull();
    });

    it('keeps the exit shut until Molly has the cartridge', () => {
      const state = emptyRun();
      state.player = { ...state.exit };
      step(state, still, DT);
      expect(state.phase).toBe('playing');
      expect(state.message).toMatch(/cartridge/);
    });

    it('extracts with the cartridge and scores the escape', () => {
      const state = emptyRun();
      state.hasCartridge = true;
      state.player = { ...state.exit };
      step(state, still, DT);
      expect(state.phase).toBe('over');
      expect(state.outcome).toBe('escaped');
      expect(state.score).toBe(scoreFor(state));
      expect(state.score).toBeGreaterThan(ESCAPE_POINTS);
    });

    it('collects optional data shards', () => {
      const state = emptyRun();
      const shards = state.shards.length;
      state.player = { ...state.shards[0] };
      step(state, still, DT);
      expect(state.shardsTaken).toBe(1);
      expect(state.shards).toHaveLength(shards - 1);
    });

    it('ends the run when time runs out', () => {
      const state = emptyRun();
      state.elapsed = TIME_LIMIT - DT / 2;
      step(state, still, DT);
      expect(state.outcome).toBe('timeout');
      expect(state.score).toBe(0);
    });
  });

  describe('the reflex sprint augmentation', () => {
    it('speeds Molly up for its duration, then cools down', () => {
      const state = emptyRun();
      expect(activateSprint(state)).toBe(true);
      expect(playerSpeed(state)).toBe(PLAYER_SPEED * SPRINT_MULTIPLIER);
      expect(activateSprint(state)).toBe(false);
      run(state, SPRINT_DURATION + DT);
      expect(playerSpeed(state)).toBe(PLAYER_SPEED);
      expect(state.sprintCooldown).toBeGreaterThan(SPRINT_COOLDOWN - 0.1);
      expect(activateSprint(state)).toBe(false);
      run(state, SPRINT_COOLDOWN + DT);
      expect(state.sprintCooldown).toBe(0);
      expect(activateSprint(state)).toBe(true);
    });

    it('covers more ground while it runs', () => {
      const plain = emptyRun();
      const sprinting = emptyRun();
      activateSprint(sprinting);
      plain.player = sprinting.player = tileCenter(2, 7);
      run(plain, 0.5, { dx: 1, dy: 0 });
      run(sprinting, 0.5, { dx: 1, dy: 0 });
      expect(sprinting.player.x - tileCenter(2, 7).x).toBeCloseTo(
        (plain.player.x - tileCenter(2, 7).x) * SPRINT_MULTIPLIER,
        -1,
      );
    });

    it('cannot fire outside a run', () => {
      expect(activateSprint(createState())).toBe(false);
    });
  });

  describe('scoring', () => {
    it('rewards speed, stealth and data', () => {
      const state = emptyRun();
      state.outcome = 'escaped';
      state.elapsed = 40.5;
      state.alert = 0;
      state.shardsTaken = 2;
      expect(scoreFor(state)).toBe(
        ESCAPE_POINTS + 79 * TIME_BONUS_PER_SECOND + 2 * STEALTH_BONUS_PER_LEVEL + 2 * SHARD_POINTS,
      );
      state.alert = 1;
      state.shardsTaken = 0;
      expect(scoreFor(state)).toBe(
        ESCAPE_POINTS + 79 * TIME_BONUS_PER_SECOND + STEALTH_BONUS_PER_LEVEL,
      );
      state.alert = 2;
      expect(scoreFor(state)).toBe(ESCAPE_POINTS + 79 * TIME_BONUS_PER_SECOND);
    });

    it('reports a finished run’s score exactly once', () => {
      const state = emptyRun();
      const reported: number[] = [];
      const record = (score: number) => reported.push(score);
      expect(reportScore(state, record)).toBe(false);
      state.hasCartridge = true;
      state.player = { ...state.exit };
      step(state, still, DT);
      expect(reportScore(state, record)).toBe(true);
      expect(reportScore(state, record)).toBe(false);
      step(state, still, DT);
      expect(reportScore(state, record)).toBe(false);
      expect(reported).toEqual([state.score]);
    });

    it('restarts with a fresh, unreported run', () => {
      const state = restart();
      expect(state.phase).toBe('playing');
      expect(state).toEqual({ ...createState(), phase: 'playing' });
    });
  });

  describe('keyboard input', () => {
    it('keeps a direction while any of its keys is held', () => {
      const held = new Set(['ArrowUp', 'KeyW']);
      expect(heldInput(held)).toEqual({ dx: 0, dy: -1 });
      held.delete('KeyW');
      expect(heldInput(held)).toEqual({ dx: 0, dy: -1 });
      held.delete('ArrowUp');
      expect(heldInput(held)).toEqual({ dx: 0, dy: 0 });
    });

    it('combines directions and ignores other keys', () => {
      expect(heldInput(['KeyD', 'ArrowDown', 'KeyQ'])).toEqual({ dx: 1, dy: 1 });
      expect(heldInput(['ArrowLeft', 'KeyD'])).toEqual({ dx: 0, dy: 0 });
    });
  });

  it('can be finished without being seen at all', () => {
    const state = restart();
    let seenSteps = 0;
    walk(
      state,
      [
        2, // let the corridor guard walk away east
        [3, 1],
        [3, 4],
        [7, 4],
        [7, 7],
        [9, 7],
        [9, 4], // the vault
        1.5, // let the corridor camera sweep away from the vault door
        [9, 7],
        [1, 7],
        [1, 12], // the exit
      ],
      () => {
        if (state.seen) seenSteps += 1;
      },
    );
    expect(seenSteps).toBe(0);
    expect(state.outcome).toBe('escaped');
    expect(state.alert).toBe(0);
    expect(state.hasCartridge).toBe(true);
  });
});
