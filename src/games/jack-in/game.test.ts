import { afterEach, describe, expect, it, vi } from 'vitest';
import jackIn, {
  ICEBREAKER_TIME,
  ICE_BREAK_POINTS,
  LANES,
  LEVEL_TIME,
  MAX_INTEGRITY,
  MAX_LEVEL,
  MAX_MULTIPLIER,
  MAX_STEP,
  MIN_ROW_GAP,
  PACKET_POINTS,
  RESTART_DELAY,
  canRestart,
  createState,
  finishRound,
  generateRow,
  leavesSafeLane,
  levelAt,
  maxIceFor,
  move,
  multiplierFor,
  resolveCell,
  rowSpacingFor,
  speedFor,
  step,
  type Cell,
} from './game';

/** A small seeded generator, so the long runs below are repeatable. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const empty = (): Cell[] => Array<Cell>(LANES).fill('empty');

describe('jack in', () => {
  it('starts in the middle lane with full integrity and no score', () => {
    const state = createState();
    expect(state.lane).toBe(2);
    expect(state.integrity).toBe(MAX_INTEGRITY);
    expect(state.score).toBe(0);
    expect(state.phase).toBe('playing');
  });

  it('moves one lane at a time and stops at the walls', () => {
    const state = createState();
    expect(move(state, -1)).toBe(true);
    expect(state.lane).toBe(1);
    move(state, -1);
    expect(move(state, -1)).toBe(false);
    expect(state.lane).toBe(0);
    for (let i = 0; i < 10; i++) move(state, 1);
    expect(state.lane).toBe(LANES - 1);
  });

  it('builds the multiplier with each packet in a row, up to the cap', () => {
    const state = createState();
    resolveCell(state, 'packet');
    resolveCell(state, 'packet');
    resolveCell(state, 'packet');
    expect(state.score).toBe(PACKET_POINTS * (1 + 2 + 3));
    expect(state.streak).toBe(3);
    expect(multiplierFor(100)).toBe(MAX_MULTIPLIER);
  });

  it('keeps the multiplier when a packet goes by uncollected', () => {
    const state = createState();
    resolveCell(state, 'packet');
    resolveCell(state, 'empty');
    resolveCell(state, 'packet');
    expect(state.score).toBe(PACKET_POINTS * (1 + 2));
  });

  it('damages integrity and resets the multiplier on a collision', () => {
    const state = createState();
    resolveCell(state, 'packet');
    resolveCell(state, 'packet');
    resolveCell(state, 'ice');
    expect(state.integrity).toBe(MAX_INTEGRITY - 1);
    expect(state.streak).toBe(0);
    resolveCell(state, 'packet');
    expect(state.score).toBe(PACKET_POINTS * (1 + 2 + 1));
  });

  it('breaks ICE without damage while an icebreaker runs, then wears off', () => {
    // Rows from this generator only hold ICE in the far right lane.
    const state = createState(() => 0.99);
    resolveCell(state, 'packet');
    resolveCell(state, 'breaker');
    expect(state.icebreaker).toBe(ICEBREAKER_TIME);
    resolveCell(state, 'ice');
    expect(state.integrity).toBe(MAX_INTEGRITY);
    expect(state.streak).toBe(1);
    expect(state.score).toBe(PACKET_POINTS + ICE_BREAK_POINTS);

    step(state, ICEBREAKER_TIME);
    expect(state.icebreaker).toBe(0);
    resolveCell(state, 'ice');
    expect(state.integrity).toBe(MAX_INTEGRITY - 1);
  });

  it('collects what reaches you in your lane, and only that', () => {
    const state = createState();
    state.rows = [{ cells: ['ice', 'ice', 'packet', 'ice', 'ice'], z: 0.01 }];
    state.sinceSpawn = 0;
    step(state, 0.05);
    expect(state.score).toBe(PACKET_POINTS);
    expect(state.integrity).toBe(MAX_INTEGRITY);
    expect(state.rows[0].cells[2]).toBe('empty');
  });

  it('hits a construct in your lane', () => {
    const state = createState();
    state.rows = [{ cells: ['empty', 'empty', 'ice', 'empty', 'empty'], z: 0.01 }];
    state.sinceSpawn = 0;
    step(state, 0.05);
    expect(state.integrity).toBe(MAX_INTEGRITY - 1);
  });

  it('breaks ICE that arrives before the icebreaker runs out within one step', () => {
    const state = createState();
    state.icebreaker = 0.02;
    // At level 1 this row reaches you 0.01 s into the step.
    state.rows = [{ cells: ['empty', 'empty', 'ice', 'empty', 'empty'], z: speedFor(1) * 0.01 }];
    state.sinceSpawn = 0;
    step(state, 0.05);
    expect(state.integrity).toBe(MAX_INTEGRITY);
    expect(state.score).toBe(ICE_BREAK_POINTS);
    expect(state.icebreaker).toBe(0);
  });

  it('takes damage from ICE that arrives after the icebreaker runs out within one step', () => {
    const state = createState();
    state.icebreaker = 0.01;
    // At level 1 this row reaches you 0.02 s into the step.
    state.rows = [{ cells: ['empty', 'empty', 'ice', 'empty', 'empty'], z: speedFor(1) * 0.02 }];
    state.sinceSpawn = 0;
    step(state, 0.05);
    expect(state.integrity).toBe(MAX_INTEGRITY - 1);
    expect(state.score).toBe(0);
  });

  it('plays a long step out the same as many short ones', () => {
    const long = createState(seeded(3));
    const short = createState(seeded(3));
    step(long, 5);
    for (let i = 0; i < 5 / MAX_STEP; i++) step(short, MAX_STEP);
    const view = (state: typeof long) => ({ ...state, random: undefined });
    expect(view(long)).toEqual(view(short));
    expect(long.rows.length).toBeGreaterThan(1);
  });

  it('keeps rows evenly spaced when a spawn overshoots', () => {
    const state = createState(() => 0.99);
    for (let i = 0; i < 400; i++) step(state, 1 / 60);
    const zs = state.rows.map((row) => row.z);
    for (let i = 1; i < zs.length; i++) {
      expect(zs[i] - zs[i - 1]).toBeCloseTo(rowSpacingFor(levelAt(state.time)), 9);
    }
  });

  it('ends the round when integrity reaches zero', () => {
    const state = createState();
    for (let i = 0; i < MAX_INTEGRITY; i++) resolveCell(state, 'ice');
    expect(state.integrity).toBe(0);
    expect(state.phase).toBe('over');
    expect(move(state, 1)).toBe(false);
  });

  it('records the final score exactly once per round', () => {
    const record = vi.fn();
    const state = createState();
    finishRound(state, record);
    expect(record).not.toHaveBeenCalled();

    resolveCell(state, 'packet');
    for (let i = 0; i < MAX_INTEGRITY; i++) resolveCell(state, 'ice');
    finishRound(state, record);
    finishRound(state, record);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith('jack-in', PACKET_POINTS);
  });

  it('waits a moment before a restart, then starts a fresh round', () => {
    const state = createState();
    for (let i = 0; i < MAX_INTEGRITY; i++) resolveCell(state, 'ice');
    expect(canRestart(state)).toBe(false);
    step(state, RESTART_DELAY);
    expect(canRestart(state)).toBe(true);
    expect(canRestart(createState())).toBe(false);
  });

  it('speeds up and adds constructs as the levels rise', () => {
    expect(levelAt(0)).toBe(1);
    expect(levelAt(LEVEL_TIME)).toBe(2);
    expect(levelAt(LEVEL_TIME * 100)).toBe(MAX_LEVEL);
    expect(speedFor(MAX_LEVEL)).toBeGreaterThan(speedFor(1));
    expect(maxIceFor(MAX_LEVEL)).toBeGreaterThan(maxIceFor(1));
    expect(maxIceFor(MAX_LEVEL)).toBeLessThan(LANES);
  });

  it('keeps rows far enough apart to react, even across a level change', () => {
    for (let level = 1; level <= MAX_LEVEL; level++) {
      const next = Math.min(MAX_LEVEL, level + 1);
      expect(rowSpacingFor(level) / speedFor(next)).toBeGreaterThanOrEqual(MIN_ROW_GAP);
    }
  });

  it('spots a row that leaves no way through', () => {
    expect(leavesSafeLane(empty(), ['ice', 'ice', 'ice', 'ice', 'ice'])).toBe(false);
    // Safe only in lane 0 then only in lane 4: too far to move in time.
    expect(
      leavesSafeLane(['empty', 'ice', 'ice', 'ice', 'ice'], ['ice', 'ice', 'ice', 'ice', 'empty']),
    ).toBe(false);
    expect(
      leavesSafeLane(['empty', 'ice', 'ice', 'ice', 'ice'], ['ice', 'empty', 'ice', 'ice', 'ice']),
    ).toBe(true);
  });

  it('always generates a row you can reach a safe lane in', () => {
    const random = seeded(42);
    let previous = empty();
    for (let i = 0; i < 5000; i++) {
      const level = 1 + (i % MAX_LEVEL);
      const row = generateRow(previous, level, random);
      expect(row).toHaveLength(LANES);
      expect(leavesSafeLane(previous, row)).toBe(true);
      expect(row.filter((cell) => cell === 'ice').length).toBeLessThanOrEqual(maxIceFor(level));
      previous = row;
    }
  });

  it('can survive a long run by always moving to a safe lane', () => {
    const state = createState(seeded(7));
    // Play for every level: before each row arrives, step to the nearest safe lane.
    for (let t = 0; t < LEVEL_TIME * MAX_LEVEL + 30; t += 1 / 60) {
      const next = state.rows.filter((row) => row.z > 0).sort((a, b) => a.z - b.z)[0];
      if (next && next.cells[state.lane] === 'ice') {
        const left = next.cells[state.lane - 1];
        move(state, left !== undefined && left !== 'ice' ? -1 : 1);
      }
      step(state, 1 / 60);
    }
    expect(state.phase).toBe('playing');
    expect(state.integrity).toBe(MAX_INTEGRITY);
    expect(state.score).toBeGreaterThan(0);
  });
});

describe('jack in start', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('removes every listener and the animation frame when you leave', () => {
    const added = new Map<string, unknown>();
    const removed = new Map<string, unknown>();
    const target = (name: string) => ({
      addEventListener: (type: string, fn: unknown) => added.set(`${name}:${type}`, fn),
      removeEventListener: (type: string, fn: unknown) => removed.set(`${name}:${type}`, fn),
    });
    const cancelled: number[] = [];
    vi.stubGlobal('window', target('window'));
    vi.stubGlobal('requestAnimationFrame', () => 17);
    vi.stubGlobal('cancelAnimationFrame', (id: number) => cancelled.push(id));

    const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
    const canvas = { ...target('canvas'), getContext: () => ctx } as unknown as HTMLCanvasElement;

    const stop = jackIn.start(canvas);
    expect(added.size).toBeGreaterThan(0);
    stop();
    expect(removed).toEqual(added);
    expect(cancelled).toEqual([17]);
  });
});
