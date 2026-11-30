import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordScore } from '../../carnival';
import {
  FEEDBACK_TIME,
  GAP_TIME,
  INTERFERENCE_FROM_ROUND,
  RECONSTRUCTION_ROUNDS,
  SHAPES,
  SHOW_TIME,
  START_LIVES,
  accuracy,
  buildRound,
  createState,
  enter,
  flatline,
  interferenceCount,
  padAt,
  padRect,
  press,
  reconstruction,
  reportScore,
  scoreForSequence,
  sequenceLength,
  shapeForKey,
  step,
  visibleFragment,
  type FlatlineState,
  type Shape,
} from './game';

vi.mock('../../carnival', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../carnival')>()),
  recordScore: vi.fn(),
}));

/** Plays playback through to the input phase. */
function finishPlayback(state: FlatlineState) {
  step(state, state.playback.length * (SHOW_TIME + GAP_TIME));
}

/** Enters the whole sequence correctly. */
function enterSequence(state: FlatlineState) {
  for (const shape of [...state.sequence]) press(state, shape);
}

function wrongShape(state: FlatlineState): Shape {
  return SHAPES.find((s) => s !== state.sequence[state.inputIndex])!;
}

describe('flatline', () => {
  it('starts on round 1 with full lives, showing a sequence of 3', () => {
    const state = createState(7);
    expect(state.round).toBe(1);
    expect(state.lives).toBe(START_LIVES);
    expect(state.score).toBe(0);
    expect(state.phase).toBe('showing');
    expect(state.sequence).toHaveLength(3);
  });

  it('plays the same sequences for the same seed, and different ones for another', () => {
    const a = createState(42);
    const b = createState(42);
    expect(b.playback).toEqual(a.playback);
    finishPlayback(a);
    finishPlayback(b);
    enterSequence(a);
    enterSequence(b);
    step(a, FEEDBACK_TIME);
    step(b, FEEDBACK_TIME);
    expect(b.playback).toEqual(a.playback);

    const seeds = [1, 2, 3, 4, 5].map((seed) => createState(seed).sequence.join());
    expect(new Set(seeds).size).toBeGreaterThan(1);
  });

  it('never shows the same fragment twice in a row within a sequence', () => {
    for (let seed = 0; seed < 50; seed++) {
      const state = createState(seed);
      state.round = 8;
      buildRound(state);
      state.sequence.forEach((shape, i) => expect(shape).not.toBe(state.sequence[i - 1]));
    }
  });

  it('makes sequences longer each round and adds interference from round 3', () => {
    expect([1, 2, 3, 4].map(sequenceLength)).toEqual([3, 4, 5, 6]);
    expect(interferenceCount(INTERFERENCE_FROM_ROUND - 1)).toBe(0);
    expect(interferenceCount(INTERFERENCE_FROM_ROUND)).toBe(1);
    expect(interferenceCount(INTERFERENCE_FROM_ROUND + 2)).toBe(2);
    expect(interferenceCount(50)).toBe(3);
  });

  it('moves to a longer sequence after a success', () => {
    const state = createState(3);
    finishPlayback(state);
    enterSequence(state);
    expect(state.phase).toBe('success');
    step(state, FEEDBACK_TIME);
    expect(state.round).toBe(2);
    expect(state.phase).toBe('showing');
    expect(state.sequence).toHaveLength(4);
  });

  it('mixes marked interference into playback but leaves it out of the sequence', () => {
    const state = createState(9);
    state.round = INTERFERENCE_FROM_ROUND + 2;
    buildRound(state);
    const noise = state.playback.filter((f) => f.interference);
    expect(noise).toHaveLength(2);
    expect(state.playback[0].interference).toBe(false);
    expect(state.playback.filter((f) => !f.interference).map((f) => f.shape)).toEqual(
      state.sequence,
    );
  });

  it('shows one fragment at a time with a gap, then waits for input', () => {
    const state = createState(5);
    expect(visibleFragment(state)).toEqual(state.playback[0]);
    step(state, SHOW_TIME + 0.01);
    expect(visibleFragment(state)).toBeUndefined();
    step(state, GAP_TIME);
    expect(visibleFragment(state)).toEqual(state.playback[1]);
    finishPlayback(state);
    expect(state.phase).toBe('input');
  });

  it('ignores input during playback', () => {
    const state = createState(5);
    expect(press(state, state.sequence[0])).toBe('ignored');
    expect(state.totalInputs).toBe(0);
  });

  it('accepts the sequence in order and scores it with the streak bonus', () => {
    const state = createState(11);
    finishPlayback(state);
    expect(press(state, state.sequence[0])).toBe('correct');
    expect(press(state, state.sequence[1])).toBe('correct');
    expect(press(state, state.sequence[2])).toBe('complete');
    expect(state.score).toBe(scoreForSequence(3, 0));
    expect(state.streak).toBe(1);

    step(state, FEEDBACK_TIME);
    finishPlayback(state);
    enterSequence(state);
    expect(state.score).toBe(scoreForSequence(3, 0) + scoreForSequence(4, 1));
    expect(state.bestStreak).toBe(2);
  });

  it('scores 10 per fragment plus 5 per sequence already in the streak', () => {
    expect(scoreForSequence(3, 0)).toBe(30);
    expect(scoreForSequence(5, 2)).toBe(60);
  });

  it('treats entering an interference fragment as an error', () => {
    for (let seed = 0; seed < 50; seed++) {
      const state = createState(seed);
      state.round = INTERFERENCE_FROM_ROUND;
      buildRound(state);
      finishPlayback(state);
      const noise = state.playback.find((f) => f.interference)!;
      if (noise.shape === state.sequence[0]) continue;
      expect(press(state, noise.shape)).toBe('wrong');
      return;
    }
    throw new Error('no seed put a distinct interference fragment first');
  });

  it('costs a life on a wrong fragment, breaks the streak and replays the round', () => {
    const state = createState(13);
    finishPlayback(state);
    enterSequence(state);
    step(state, FEEDBACK_TIME);
    finishPlayback(state);
    expect(press(state, wrongShape(state))).toBe('wrong');
    expect(state.lives).toBe(START_LIVES - 1);
    expect(state.streak).toBe(0);
    expect(state.phase).toBe('error');
    step(state, FEEDBACK_TIME);
    expect(state.round).toBe(2);
    expect(state.phase).toBe('showing');
    expect(state.inputIndex).toBe(0);
  });

  it('ends the run when the last life is lost', () => {
    const state = createState(17);
    for (let life = START_LIVES; life > 0; life--) {
      finishPlayback(state);
      press(state, wrongShape(state));
      step(state, FEEDBACK_TIME);
    }
    expect(state.lives).toBe(0);
    expect(state.phase).toBe('over');
    step(state, 10);
    expect(state.phase).toBe('over');
    expect(press(state, SHAPES[0])).toBe('ignored');
  });

  it('tracks accuracy and reconstruction progress', () => {
    const state = createState(19);
    expect(accuracy(state)).toBe(1);
    finishPlayback(state);
    press(state, state.sequence[0]);
    press(state, wrongShape(state));
    expect(accuracy(state)).toBe(0.5);
    expect(reconstruction(state)).toBe(0);
    state.sequencesCompleted = RECONSTRUCTION_ROUNDS / 2;
    expect(reconstruction(state)).toBe(0.5);
    state.sequencesCompleted = RECONSTRUCTION_ROUNDS + 3;
    expect(reconstruction(state)).toBe(1);
  });

  it('records the score exactly once, when the run is over', () => {
    const record = vi.fn();
    const state = createState(23);
    expect(reportScore(state, record)).toBe(false);
    state.score = 120;
    state.phase = 'over';
    expect(reportScore(state, record)).toBe(true);
    expect(reportScore(state, record)).toBe(false);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(120);
    expect(createState(23).scoreRecorded).toBe(false);
  });

  it('records the score on the input that ends the run, without waiting for a frame', () => {
    const record = vi.fn();
    const state = createState(29);
    finishPlayback(state);
    enterSequence(state);
    const score = state.score;
    for (let life = 1; life < START_LIVES; life++) {
      step(state, FEEDBACK_TIME);
      finishPlayback(state);
      expect(enter(state, wrongShape(state), record)).toBe('wrong');
      expect(record).not.toHaveBeenCalled();
    }
    step(state, FEEDBACK_TIME);
    finishPlayback(state);
    expect(enter(state, wrongShape(state), record)).toBe('wrong');
    expect(state.phase).toBe('over');
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(score);
    expect(enter(state, SHAPES[0], record)).toBe('ignored');
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('maps keys 1 to 6 and the pads to the six shapes', () => {
    expect(SHAPES.map((_, i) => shapeForKey(String(i + 1)))).toEqual([...SHAPES]);
    expect(shapeForKey('0')).toBeUndefined();
    expect(shapeForKey('7')).toBeUndefined();
    expect(shapeForKey('a')).toBeUndefined();
    SHAPES.forEach((shape, i) => {
      const r = padRect(i);
      expect(padAt(r.x + r.size / 2, r.y + r.size / 2)).toBe(shape);
    });
    expect(padAt(5, 5)).toBeUndefined();
  });
});

describe('flatline start', () => {
  beforeEach(() => vi.mocked(recordScore).mockClear());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /**
   * Starts the game with stubbed browser globals. It mirrors the game's state in `shadow`,
   * from the same seed and the same frame times, so a test knows which key is wrong.
   */
  function startWithFakes() {
    const listeners = new Map<string, (event: unknown) => void>();
    const fakeTarget = {
      addEventListener: vi.fn((type: string, fn: (event: unknown) => void) =>
        listeners.set(type, fn),
      ),
      removeEventListener: vi.fn((type: string, fn: unknown) => {
        if (listeners.get(type) === fn) listeners.delete(type);
      }),
    };
    const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
    const canvas = {
      ...fakeTarget,
      getContext: () => ctx,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 500 }),
    } as unknown as HTMLCanvasElement;
    vi.stubGlobal('window', fakeTarget);
    let frame: FrameRequestCallback = () => undefined;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((fn: FrameRequestCallback) => {
        frame = fn;
        return 1;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.spyOn(performance, 'now').mockReturnValue(0);
    vi.spyOn(Math, 'random').mockReturnValue(0);

    const shadow = createState(0);
    let time = 0;
    const stop = flatline.start(canvas);
    const advance = (seconds: number) => {
      for (let t = 0; t < seconds; t += 0.05) {
        time += 50;
        frame(time);
        step(shadow, 0.05);
      }
    };
    const key = (key: string) => listeners.get('keydown')!({ key });
    const pressWrong = () => {
      const shape = wrongShape(shadow);
      press(shadow, shape);
      key(String(SHAPES.indexOf(shape) + 1));
    };
    const toInput = () => {
      for (let frames = 0; shadow.phase !== 'input' && frames < 1000; frames++) advance(0.05);
      expect(shadow.phase).toBe('input');
    };
    /** Restores one sequence, then plays to the final wrong key, with no frame after it. */
    const loseRun = () => {
      toInput();
      for (const shape of [...shadow.sequence]) {
        press(shadow, shape);
        key(String(SHAPES.indexOf(shape) + 1));
      }
      for (let life = 0; life < START_LIVES; life++) {
        toInput();
        pressWrong();
      }
      expect(shadow.phase).toBe('over');
      return shadow.score;
    };
    return { stop, advance, key, loseRun };
  }

  it('keeps a finished score when Enter restarts straight after the last wrong key', () => {
    const game = startWithFakes();
    const score = game.loseRun();
    expect(score).toBeGreaterThan(0);
    game.key('Enter');
    expect(recordScore).toHaveBeenCalledTimes(1);
    expect(recordScore).toHaveBeenCalledWith('flatline', score);
    game.advance(1);
    game.stop();
    expect(recordScore).toHaveBeenCalledTimes(1);
  });

  it('keeps a finished score when stopped straight after the last wrong key', () => {
    const game = startWithFakes();
    const score = game.loseRun();
    game.stop();
    expect(recordScore).toHaveBeenCalledTimes(1);
    expect(recordScore).toHaveBeenCalledWith('flatline', score);
  });

  it('records a finished run once, however long the game over screen stays up', () => {
    const game = startWithFakes();
    game.loseRun();
    game.advance(2);
    game.key('1');
    game.stop();
    expect(recordScore).toHaveBeenCalledTimes(1);
  });

  it('removes its listeners and cancels its frame when stopped', () => {
    const listeners = new Map<string, unknown>();
    const fakeTarget = {
      addEventListener: vi.fn((type: string, fn: unknown) => listeners.set(type, fn)),
      removeEventListener: vi.fn((type: string, fn: unknown) => {
        if (listeners.get(type) === fn) listeners.delete(type);
      }),
    };
    const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
    const canvas = {
      ...fakeTarget,
      getContext: () => ctx,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 500 }),
    } as unknown as HTMLCanvasElement;
    vi.stubGlobal('window', fakeTarget);
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 99),
    );
    const cancel = vi.fn();
    vi.stubGlobal('cancelAnimationFrame', cancel);

    const stop = flatline.start(canvas);
    expect([...listeners.keys()].sort()).toEqual(['keydown', 'pointerdown']);
    stop();
    expect(listeners.size).toBe(0);
    expect(cancel).toHaveBeenCalledWith(99);
  });
});
