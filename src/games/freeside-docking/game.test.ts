import { describe, expect, it } from 'vitest';
import freesideDocking, {
  BUTTONS,
  FUEL_BURN,
  LEVELS,
  NO_INPUT,
  STATION_RADIUS,
  THRUST_ACCEL,
  TIME_LIMIT,
  TOLERANCE,
  buttonAt,
  createState,
  keyboardInput,
  nextPort,
  readDock,
  scoreDock,
  step,
  takeFinalScore,
  type Level,
} from './game';

/** A still port at (400, 250) whose mouth faces left, at x = 370, and a shuttle facing it. */
const straightIn: Level = {
  name: 'Test',
  shuttle: { x: 300, y: 250, heading: 0 },
  port: { motion: { x: 400, y: 250 }, facing: Math.PI, spin: 0 },
  obstacles: [],
  fuel: 100,
};

const THRUST = { ...NO_INPUT, thrust: true };

function flyIn(vx: number, changes: Partial<Level['shuttle']> = {}) {
  const state = createState([straightIn, straightIn]);
  Object.assign(state.shuttle, changes, { vx });
  step(state, 20, NO_INPUT);
  return state;
}

describe('freeside docking', () => {
  it('is the folder the midway finds it in', () => {
    expect(freesideDocking.id).toBe('freeside-docking');
  });

  it('starts on the first port with a full tank and no score', () => {
    const state = createState();
    expect(state.levelIndex).toBe(0);
    expect(state.fuel).toBe(LEVELS[0].fuel);
    expect(state.score).toBe(0);
    expect(state.phase).toBe('flying');
  });

  it('docks when the shuttle comes in slow, straight and centred', () => {
    const state = flyIn(10);
    expect(state.phase).toBe('docked');
    expect(state.lastDock).not.toBeNull();
    expect(state.score).toBe(state.lastDock!.total);
  });

  it('crashes on contact that is too fast', () => {
    const state = flyIn(TOLERANCE.speed + 10);
    expect(state.phase).toBe('over');
    expect(state.outcome).toBe('unsafe-dock');
    expect(state.failed).toEqual({ offset: true, angle: true, speed: false });
    expect(state.score).toBe(0);
  });

  it('crashes on contact at an angle', () => {
    const state = flyIn(10, { heading: TOLERANCE.angle + 0.05 });
    expect(state.outcome).toBe('unsafe-dock');
    expect(state.failed?.angle).toBe(false);
  });

  it('crashes on contact off the centre line', () => {
    const state = flyIn(10, { y: 250 + TOLERANCE.offset + 3 });
    expect(state.outcome).toBe('unsafe-dock');
    expect(state.failed?.offset).toBe(false);
  });

  it('crashes into the station from behind the mouth', () => {
    const state = createState([{ ...straightIn, port: { ...straightIn.port, facing: 0 } }]);
    state.shuttle.vx = 10;
    step(state, 20, NO_INPUT);
    expect(state.outcome).toBe('station');
  });

  it('crashes into debris on the way', () => {
    const state = createState([
      { ...straightIn, obstacles: [{ motion: { x: 340, y: 250 }, radius: 10 }] },
    ]);
    state.shuttle.vx = 10;
    step(state, 20, NO_INPUT);
    expect(state.outcome).toBe('debris');
  });

  it('ends the round when the shuttle drifts off the screen', () => {
    const state = createState([straightIn]);
    state.shuttle.vx = -100;
    step(state, 10, NO_INPUT);
    expect(state.outcome).toBe('lost');
  });

  it('ends the round when time runs out', () => {
    const state = createState([straightIn]);
    step(state, TIME_LIMIT - 1, NO_INPUT);
    expect(state.phase).toBe('flying');
    step(state, 2, NO_INPUT);
    expect(state.outcome).toBe('timeout');
  });

  it('burns fuel while thrusting and pushes along the heading', () => {
    const state = createState([straightIn]);
    state.shuttle.x = 100;
    step(state, 1, THRUST);
    expect(state.fuel).toBeCloseTo(straightIn.fuel - FUEL_BURN, 6);
    expect(state.shuttle.vx).toBeCloseTo(THRUST_ACCEL, 6);
    expect(state.shuttle.vy).toBeCloseTo(0, 6);
  });

  it('never lets fuel go negative, and gives no push once empty', () => {
    const state = createState([straightIn]);
    state.shuttle.x = 100;
    state.fuel = 0.05;
    step(state, 1, THRUST);
    expect(state.fuel).toBe(0);
    // 0.05 fuel lasts 0.005 s of thrust.
    expect(state.shuttle.vx).toBeCloseTo((THRUST_ACCEL * 0.05) / FUEL_BURN, 6);
    step(state, 1, THRUST);
    expect(state.fuel).toBe(0);
    expect(state.thrusting).toBe(false);
  });

  it('flies the same path at 30, 60 and 144 frames a second', () => {
    const paths = [30, 60, 144].map((fps) => {
      const state = createState([straightIn]);
      state.shuttle.x = 100;
      for (let i = 0; i < fps * 2; i++) {
        step(state, 1 / fps, i < fps ? { ...THRUST, right: true } : NO_INPUT);
      }
      return { ...state.shuttle, fuel: state.fuel, time: state.time };
    });
    for (const path of paths.slice(1)) {
      for (const key of ['x', 'y', 'vx', 'vy', 'heading', 'fuel', 'time'] as const) {
        expect(path[key]).toBeCloseTo(paths[0][key], 3);
      }
    }
  });

  it('measures speed relative to a moving port', () => {
    const moving = { motion: { x: 400, y: 250, ampY: 50, period: 10 }, facing: Math.PI, spin: 0 };
    const shuttle = { x: 300, y: 250, vx: 0, vy: 0, heading: 0 };
    // At t = 0 the port moves at its fastest: amplitude times 2 PI over the period.
    expect(readDock(shuttle, moving, 0).speed).toBeCloseTo((50 * Math.PI * 2) / 10, 6);
    expect(readDock({ ...shuttle, vy: (50 * Math.PI * 2) / 10 }, moving, 0).speed).toBeCloseTo(
      0,
      6,
    );
  });

  it('measures speed and angle against a turning port', () => {
    const turning = { motion: { x: 400, y: 250 }, facing: Math.PI, spin: 0.2 };
    const shuttle = { x: 300, y: 250, vx: 0, vy: 0, heading: 0 };
    expect(readDock(shuttle, turning, 0).speed).toBeCloseTo(0.2 * STATION_RADIUS, 6);
    expect(readDock(shuttle, turning, 1).angle).toBeCloseTo(0.2, 6);
  });

  it('scores fuel left, precision and time', () => {
    const perfect = { range: 0, offset: 0, angle: 0, speed: 0 };
    expect(scoreDock(100, 100, perfect, 0)).toEqual({
      fuel: 100,
      precision: 100,
      time: 100,
      total: 300,
    });
    const edge = {
      range: 0,
      offset: TOLERANCE.offset,
      angle: TOLERANCE.angle,
      speed: TOLERANCE.speed,
    };
    expect(scoreDock(25, 100, edge, TIME_LIMIT / 2)).toEqual({
      fuel: 25,
      precision: 0,
      time: 50,
      total: 75,
    });
    const halfSpeed = { ...perfect, speed: TOLERANCE.speed / 2 };
    expect(scoreDock(0, 100, halfSpeed, TIME_LIMIT * 2).precision).toBe(83);
    expect(scoreDock(0, 100, halfSpeed, TIME_LIMIT * 2).time).toBe(0);
  });

  it('moves on to the next port and adds its score', () => {
    const state = flyIn(10);
    const first = state.score;
    expect(nextPort(state)).toBe(true);
    expect(state.levelIndex).toBe(1);
    expect(state.phase).toBe('flying');
    expect(state.fuel).toBe(straightIn.fuel);
    expect(state.time).toBe(0);
    state.shuttle.vx = 10;
    step(state, 20, NO_INPUT);
    expect(state.phase).toBe('over');
    expect(state.outcome).toBe('complete');
    expect(state.score).toBeGreaterThan(first);
    expect(nextPort(state)).toBe(false);
  });

  it('gives the final score exactly once, and only when the round is over', () => {
    const state = flyIn(10);
    expect(takeFinalScore(state)).toBeNull();
    nextPort(state);
    state.shuttle.vx = 100;
    step(state, 20, NO_INPUT);
    expect(state.phase).toBe('over');
    expect(takeFinalScore(state)).toBe(state.score);
    expect(takeFinalScore(state)).toBeNull();
    step(state, 1, NO_INPUT);
    expect(takeFinalScore(state)).toBeNull();
  });

  it('stops the physics once the round is over', () => {
    const state = flyIn(TOLERANCE.speed + 10);
    const { x, y } = state.shuttle;
    step(state, 1, THRUST);
    expect(state.shuttle).toMatchObject({ x, y });
  });

  it('finds the touch button under a point', () => {
    const { left, right, thrust } = BUTTONS;
    expect(buttonAt(left.x + 1, left.y + 1)).toBe('left');
    expect(buttonAt(right.x + right.w / 2, right.y + right.h / 2)).toBe('right');
    expect(buttonAt(thrust.x + thrust.w - 1, thrust.y + thrust.h - 1)).toBe('thrust');
    expect(buttonAt(400, 200)).toBeNull();
  });

  it('keeps every level start clear of its station and debris', () => {
    for (const level of LEVELS) {
      const state = createState([level]);
      step(state, 0.1, NO_INPUT);
      expect(state.phase, level.name).toBe('flying');
    }
  });

  it('keeps an action on while any of its keys is held', () => {
    const held = new Set<string>();
    held.add('KeyW');
    expect(keyboardInput(held)).toEqual(THRUST);
    held.add('ArrowUp');
    expect(keyboardInput(held)).toEqual(THRUST);
    held.delete('ArrowUp');
    expect(keyboardInput(held)).toEqual(THRUST);
    held.delete('KeyW');
    expect(keyboardInput(held)).toEqual(NO_INPUT);
  });

  it('reads every action from the held keys and ignores other keys', () => {
    expect(keyboardInput(new Set(['KeyA', 'ArrowRight', 'ArrowUp', 'KeyQ']))).toEqual({
      left: true,
      right: true,
      thrust: true,
    });
    expect(keyboardInput(new Set(['KeyQ', 'Space']))).toEqual(NO_INPUT);
  });
});
