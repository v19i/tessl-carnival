import { describe, expect, it } from 'vitest';
import game, {
  CLAIMED,
  LEVEL_BONUS,
  LIVES,
  PLAYER_STEP,
  TRACE,
  UNCLAIMED,
  applyInput,
  cellAt,
  claimedPercent,
  createInput,
  createState,
  iceHitsTrace,
  isSafeEdge,
  loseLife,
  moveIce,
  movePlayer,
  pressDirection,
  releaseAll,
  releaseDirection,
  scoreForCapture,
  spawnIce,
  step,
  takeFinishedScore,
  type Direction,
  type Ice,
} from './game';

// A 10 x 8 matrix has an 8 x 6 interior of 48 cells, and the runner starts at (5, 7).
const still = (x: number, y: number): Ice => ({ x: x + 0.5, y: y + 0.5, vx: 0, vy: 0 });
const small = (ice: Ice[]) => createState({ cols: 10, rows: 8, ice });
const moves = (state: ReturnType<typeof small>, direction: Direction, count: number) => {
  for (let i = 0; i < count; i++) movePlayer(state, direction);
};

describe('cyberspace intrusion', () => {
  it('starts on the safe perimeter with nothing claimed', () => {
    const state = small([still(7, 3)]);
    expect(state.player).toEqual({ x: 5, y: 7 });
    expect(state.lives).toBe(LIVES);
    expect(state.score).toBe(0);
    expect(state.level).toBe(1);
    expect(state.phase).toBe('playing');
    expect(cellAt(state, 0, 0)).toBe(CLAIMED);
    expect(cellAt(state, 1, 1)).toBe(UNCLAIMED);
    expect(claimedPercent(state)).toBe(0);
  });

  it('walks the safe edge but never off the matrix', () => {
    const state = small([still(7, 3)]);
    expect(movePlayer(state, 'left')).toBe(true);
    expect(state.player).toEqual({ x: 4, y: 7 });
    expect(movePlayer(state, 'down')).toBe(false);
    expect(state.trace).toHaveLength(0);
  });

  it('only counts claimed ground touching open space as safe edge', () => {
    const state = small([still(7, 3)]);
    expect(isSafeEdge(state, 0, 0)).toBe(true);
    expect(isSafeEdge(state, 1, 1)).toBe(false);
    for (let y = 1; y < 7; y++) for (let x = 1; x < 9; x++) state.cells[y * 10 + x] = CLAIMED;
    state.cells[3 * 10 + 8] = UNCLAIMED;
    expect(isSafeEdge(state, 9, 3)).toBe(true);
    expect(isSafeEdge(state, 0, 0)).toBe(false);
  });

  it('captures the side of a closed trace that has no ICE in it', () => {
    const state = small([still(7, 3)]);
    moves(state, 'left', 3);
    moves(state, 'up', 6);
    expect(state.trace).toHaveLength(6);
    expect(cellAt(state, 2, 3)).toBe(TRACE);

    movePlayer(state, 'up');
    expect(state.trace).toHaveLength(0);
    expect(state.lastCapture).toEqual({ area: 12, points: scoreForCapture(12, 6, 1) });
    expect(cellAt(state, 1, 3)).toBe(CLAIMED);
    expect(cellAt(state, 2, 3)).toBe(CLAIMED);
    expect(cellAt(state, 3, 3)).toBe(UNCLAIMED);
    expect(claimedPercent(state)).toBe(25);
    expect(state.score).toBe(22);
  });

  it('never counts claimed ground twice', () => {
    const state = small([still(7, 3)]);
    moves(state, 'left', 3);
    moves(state, 'up', 7);
    moves(state, 'right', 2);
    moves(state, 'down', 7);
    expect(state.lastCapture?.area).toBe(12);
    expect(claimedPercent(state)).toBe(50);
  });

  it('keeps both sides when ICE is in each of them', () => {
    const state = small([still(1, 3), still(7, 3)]);
    moves(state, 'left', 3);
    moves(state, 'up', 7);
    expect(state.lastCapture?.area).toBe(6);
    expect(cellAt(state, 1, 3)).toBe(UNCLAIMED);
  });

  it('blocks the runner from crossing or doubling back over its own trace', () => {
    const state = small([still(7, 3)]);
    moves(state, 'up', 3);
    expect(movePlayer(state, 'down')).toBe(false);
    moves(state, 'left', 1);
    moves(state, 'down', 1);
    expect(movePlayer(state, 'right')).toBe(false);
    expect(state.trace).toHaveLength(5);
  });

  it('severs the trace when ICE touches it and costs a life', () => {
    const state = small([still(5, 2)]);
    moves(state, 'up', 4);
    expect(iceHitsTrace(state)).toBe(false);
    state.ice[0].y = 4.5;
    expect(iceHitsTrace(state)).toBe(true);

    step(state, 0);
    expect(state.lives).toBe(LIVES - 1);
    expect(state.trace).toHaveLength(0);
    expect(state.player).toEqual({ x: 5, y: 7 });
    expect(cellAt(state, 5, 4)).toBe(UNCLAIMED);
  });

  it('severs the trace when diagonal ICE crosses a trace cell between frames', () => {
    // A vertical trace from the top edge down to (11, 10). The level-one ICE moves
    // along x into (11, 10), then along y out to open (11, 11), all in one frame.
    const [{ vx, vy }] = spawnIce(1);
    const state = createState({ cols: 20, rows: 16, ice: [{ x: 10.9, y: 10.9, vx, vy }] });
    state.player = { x: 11, y: 0 };
    moves(state, 'down', 10);
    expect(state.player).toEqual({ x: 11, y: 10 });
    expect(iceHitsTrace(state)).toBe(false);

    step(state, 0.05);
    expect(state.lives).toBe(LIVES - 1);
    expect(state.trace).toHaveLength(0);
    expect(cellAt(state, 11, 10)).toBe(UNCLAIMED);
  });

  it('severs the trace when ICE passes over a trace cell within one axis move', () => {
    const state = small([{ x: 2.5, y: 3.5, vx: 20, vy: 0 }]);
    moves(state, 'left', 2);
    moves(state, 'up', 5);
    expect(cellAt(state, 3, 3)).toBe(TRACE);

    // From (2, 3) to (4, 3) in one step, ending past the trace.
    step(state, 0.1);
    expect(state.ice[0].x).toBeCloseTo(4.5);
    expect(state.lives).toBe(LIVES - 1);
  });

  it('reports every cell ICE crosses', () => {
    const state = small([{ x: 2.5, y: 2.5, vx: 20, vy: 10 }]);
    expect(moveIce(state, 0.1)).toEqual([
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 4, y: 2 },
      { x: 4, y: 2 },
      { x: 4, y: 3 },
    ]);
  });

  it('cannot hurt the runner on safe ground', () => {
    const state = small([still(5, 6)]);
    expect(iceHitsTrace(state)).toBe(false);
    step(state, 0.1);
    expect(state.lives).toBe(LIVES);
  });

  it('bounces ICE off claimed ground', () => {
    const state = small([{ x: 1.5, y: 3.5, vx: -10, vy: 0 }]);
    moveIce(state, 0.1);
    expect(state.ice[0].x).toBe(1.5);
    expect(state.ice[0].vx).toBe(10);
    moveIce(state, 0.1);
    expect(state.ice[0].x).toBeCloseTo(2.5);
  });

  it('moves the runner one cell per step while a direction is held', () => {
    const state = small([still(7, 3)]);
    state.direction = 'left';
    step(state, PLAYER_STEP * 2);
    expect(state.player).toEqual({ x: 3, y: 7 });
  });

  it('falls back to the other held key when one is let go', () => {
    const state = small([still(7, 3)]);
    const input = createInput();
    pressDirection(input, 'left');
    pressDirection(input, 'up');
    applyInput(input, state);
    expect(state.direction).toBe('up');
    releaseDirection(input, 'up');
    applyInput(input, state);
    expect(state.direction).toBe('left');
  });

  it('stops the runner when focus is lost until a key is pressed again', () => {
    const state = small([still(7, 3)]);
    const input = createInput();
    pressDirection(input, 'left');
    applyInput(input, state);
    releaseAll(input, state);
    expect(state.direction).toBeNull();

    // A held key's auto-repeat is not a fresh press.
    pressDirection(input, 'left', true);
    applyInput(input, state);
    step(state, PLAYER_STEP * 2);
    expect(state.direction).toBeNull();
    expect(state.player).toEqual({ x: 5, y: 7 });

    pressDirection(input, 'left');
    applyInput(input, state);
    step(state, PLAYER_STEP);
    expect(state.player).toEqual({ x: 4, y: 7 });
  });

  it('advances a level once the target percentage is claimed', () => {
    const state = small([still(8, 3)]);
    moves(state, 'right', 2);
    moves(state, 'up', 7);
    // 42 of 48 cells (87.5%) clears the 75% target.
    expect(state.lastCapture?.area).toBe(42);
    expect(state.score).toBe(scoreForCapture(42, 6, 1) + LEVEL_BONUS);
    expect(state.level).toBe(2);
    expect(claimedPercent(state)).toBe(0);
    expect(state.ice).toHaveLength(spawnIce(2).length);
    expect(state.lives).toBe(LIVES);
  });

  it('scores area and rewards efficient traces, scaled by level', () => {
    expect(scoreForCapture(6, 6, 1)).toBe(6);
    expect(scoreForCapture(12, 6, 1)).toBe(22);
    expect(scoreForCapture(42, 6, 2)).toBe(2 * (42 + 60));
  });

  it('spawns more and faster ICE as the levels go up, always the same way', () => {
    expect(spawnIce(1)).toHaveLength(2);
    expect(spawnIce(9)).toHaveLength(5);
    expect(spawnIce(3)).toEqual(spawnIce(3));
    expect(Math.hypot(spawnIce(3)[0].vx, spawnIce(3)[0].vy)).toBeGreaterThan(
      Math.hypot(spawnIce(1)[0].vx, spawnIce(1)[0].vy),
    );
  });

  it('ends the round when the last life is lost and hands over the score once', () => {
    const state = small([still(7, 3)]);
    state.score = 120;
    for (let i = 0; i < LIVES; i++) loseLife(state);
    expect(state.phase).toBe('over');
    expect(state.lives).toBe(0);
    expect(movePlayer(state, 'left')).toBe(false);
    expect(takeFinishedScore(state)).toBe(120);
    expect(takeFinishedScore(state)).toBeNull();
  });

  it('has no score to hand over while the round is still going', () => {
    expect(takeFinishedScore(small([still(7, 3)]))).toBeNull();
  });

  it('is registered under its folder name', () => {
    expect(game.id).toBe('cyberspace-intrusion');
  });
});
