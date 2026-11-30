import { describe, expect, it } from 'vitest';
import {
  BOARDS_PER_ROUND,
  DIFFICULTIES,
  E,
  EFFICIENCY_BONUS,
  N,
  POINTS_PER_OUTPUT,
  REPAIRED_PAUSE,
  S,
  W,
  createState,
  difficultyFor,
  generateBoard,
  isInteractiveTarget,
  isSolved,
  poweredTiles,
  rotateMask,
  rotateTile,
  scoreBoard,
  shapeOf,
  step,
  takeFinalScore,
  tileAt,
  turnsBetween,
  type Board,
  type DeckRepairState,
} from './game';

/** Turns every tile towards the known solution until the board is repaired. */
function solve(state: DeckRepairState): void {
  const { tiles, solution } = state.grid;
  for (let i = 0; i < tiles.length && state.phase === 'playing'; i++) {
    const turns = tiles[i].locked ? 0 : turnsBetween(tiles[i].mask, solution[i]);
    for (let k = 0; k < turns && state.phase === 'playing'; k++) rotateTile(state, i);
  }
}

function firstRotatable(state: DeckRepairState): number {
  return state.grid.tiles.findIndex((t) => !t.locked);
}

describe('tiles', () => {
  it('turns connections a quarter turn clockwise', () => {
    expect(rotateMask(N)).toBe(E);
    expect(rotateMask(E)).toBe(S);
    expect(rotateMask(S)).toBe(W);
    expect(rotateMask(W)).toBe(N);
    expect(rotateMask(N | E)).toBe(E | S);
    expect(rotateMask(W | N)).toBe(N | E);
    expect(rotateMask(N | E | S, 4)).toBe(N | E | S);
    expect(rotateMask(N | S, 2)).toBe(N | S);
  });

  it('names each shape', () => {
    expect(shapeOf(0)).toBe('empty');
    expect(shapeOf(S)).toBe('end');
    expect(shapeOf(E | W)).toBe('straight');
    expect(shapeOf(S | W)).toBe('corner');
    expect(shapeOf(N | E | W)).toBe('tee');
    expect(shapeOf(N | E | S | W)).toBe('cross');
  });

  it('counts the fewest clockwise turns between two orientations', () => {
    expect(turnsBetween(N, W)).toBe(3);
    expect(turnsBetween(N | S, E | W)).toBe(1);
    expect(turnsBetween(E | W, E | W)).toBe(0);
    expect(turnsBetween(N, N | S)).toBe(-1);
  });

  it('only carries power where both edges meet', () => {
    // A 2x2 board: source top left, output bottom right.
    const board: Pick<Board, 'size' | 'tiles' | 'source'> = {
      size: 2,
      source: 0,
      tiles: [
        { mask: E, role: 'source', locked: true },
        { mask: W | S, role: 'trace', locked: false },
        { mask: 0, role: 'trace', locked: false },
        { mask: N, role: 'output', locked: true },
      ],
    };
    expect([...poweredTiles(board)].sort()).toEqual([0, 1, 3]);
    board.tiles[1].mask = W | N;
    expect([...poweredTiles(board)].sort()).toEqual([0, 1]);
  });
});

describe('board generation', () => {
  it('always builds a scrambled board that its known solution repairs', () => {
    for (const difficulty of DIFFICULTIES) {
      for (let seed = 0; seed < 60; seed++) {
        const board = generateBoard(difficulty, seed);
        expect(board.tiles).toHaveLength(difficulty.size ** 2);
        expect(board.outputs).toHaveLength(difficulty.outputs);
        expect(board.outputs).not.toContain(board.source);
        expect(isSolved(board)).toBe(false);

        for (const [i, tile] of board.tiles.entries()) {
          const turns = turnsBetween(tile.mask, board.solution[i]);
          expect(turns).toBeGreaterThanOrEqual(0);
          if (tile.locked) expect(turns).toBe(0);
        }
        expect(board.tiles[board.source].role).toBe('source');
        for (const o of board.outputs) {
          expect(board.tiles[o].role).toBe('output');
          expect(shapeOf(board.tiles[o].mask)).toBe('end');
        }

        const solved = {
          ...board,
          tiles: board.tiles.map((t, i) => ({ ...t, mask: board.solution[i] })),
        };
        expect(isSolved(solved)).toBe(true);
        expect(board.par).toBeGreaterThan(0);
      }
    }
  });

  it('builds the same board from the same seed', () => {
    expect(generateBoard(DIFFICULTIES[2], 42)).toEqual(generateBoard(DIFFICULTIES[2], 42));
  });
});

describe('difficulty', () => {
  it('never gets easier from one board to the next', () => {
    for (let b = 2; b <= BOARDS_PER_ROUND; b++) {
      const before = difficultyFor(b - 1);
      const now = difficultyFor(b);
      expect(now.size).toBeGreaterThanOrEqual(before.size);
      expect(now.outputs).toBeGreaterThanOrEqual(before.outputs);
      expect(now.size ** 2 + now.outputs).toBeGreaterThan(before.size ** 2 + before.outputs);
    }
    expect(difficultyFor(1)).toEqual({ size: 4, outputs: 1, heatLimit: 30 });
    expect(difficultyFor(99)).toEqual(DIFFICULTIES[DIFFICULTIES.length - 1]);
  });

  it('gives each board of a round its own difficulty', () => {
    const state = createState(7);
    for (let b = 1; b <= BOARDS_PER_ROUND; b++) {
      expect(state.board).toBe(b);
      expect(state.grid.size).toBe(difficultyFor(b).size);
      expect(state.grid.outputs).toHaveLength(difficultyFor(b).outputs);
      solve(state);
      step(state, REPAIRED_PAUSE);
    }
  });
});

describe('scoring', () => {
  it('scores circuits, seconds left and moves over par', () => {
    expect(scoreBoard(2, 10.2, 6, 6)).toEqual({
      circuit: 2 * POINTS_PER_OUTPUT,
      time: 55,
      efficiency: EFFICIENCY_BONUS,
      total: 355,
    });
    expect(scoreBoard(1, 0, 9, 6).efficiency).toBe(70);
    expect(scoreBoard(1, 0, 60, 6).efficiency).toBe(0);
    expect(scoreBoard(1, -3, 1, 6).time).toBe(0);
  });
});

describe('a round', () => {
  it('starts on the first board, cool and unscored', () => {
    const state = createState(3);
    expect(state.board).toBe(1);
    expect(state.heat).toBe(0);
    expect(state.score).toBe(0);
    expect(state.phase).toBe('playing');
  });

  it('counts a move for every turn and never turns a terminal', () => {
    const state = createState(3);
    const index = firstRotatable(state);
    const before = state.grid.tiles[index].mask;
    expect(rotateTile(state, index)).toBe(true);
    expect(state.grid.tiles[index].mask).toBe(rotateMask(before));
    expect(state.moves).toBe(1);
    expect(rotateTile(state, state.grid.source)).toBe(false);
    expect(rotateTile(state, state.grid.outputs[0])).toBe(false);
    expect(state.moves).toBe(1);
  });

  it('scores a repaired board and moves on to the next after a pause', () => {
    const state = createState(5);
    step(state, 4);
    solve(state);
    expect(state.phase).toBe('repaired');
    expect(state.completed).toBe(1);
    const expected = scoreBoard(1, 30 - 4, state.moves, state.grid.par).total;
    expect(state.score).toBe(expected);
    expect(rotateTile(state, firstRotatable(state))).toBe(false);

    step(state, REPAIRED_PAUSE / 2);
    expect(state.board).toBe(1);
    step(state, REPAIRED_PAUSE / 2);
    expect(state.board).toBe(2);
    expect(state.phase).toBe('playing');
    expect(state.heat).toBe(0);
    expect(state.moves).toBe(0);
  });

  it('ends restored after the last board', () => {
    const state = createState(11);
    for (let b = 1; b <= BOARDS_PER_ROUND; b++) {
      solve(state);
      step(state, REPAIRED_PAUSE);
    }
    expect(state.phase).toBe('over');
    expect(state.outcome).toBe('restored');
    expect(state.completed).toBe(BOARDS_PER_ROUND);
    expect(state.score).toBe(state.results.reduce((sum, r) => sum + r.total, 0));
  });

  it('melts down when the heat meter fills', () => {
    const state = createState(5);
    step(state, 29.9);
    expect(state.phase).toBe('playing');
    step(state, 0.1);
    expect(state.phase).toBe('over');
    expect(state.outcome).toBe('meltdown');
    expect(state.score).toBe(0);
    expect(rotateTile(state, firstRotatable(state))).toBe(false);
  });

  it('keeps the points from boards repaired before a meltdown', () => {
    const state = createState(5);
    solve(state);
    step(state, REPAIRED_PAUSE);
    const banked = state.score;
    step(state, difficultyFor(2).heatLimit);
    expect(state.outcome).toBe('meltdown');
    expect(state.score).toBe(banked);
  });

  it('hands over the final score exactly once, when the round ends', () => {
    const state = createState(5);
    expect(takeFinalScore(state)).toBeNull();
    solve(state);
    step(state, REPAIRED_PAUSE);
    expect(takeFinalScore(state)).toBeNull();
    step(state, 100);
    expect(takeFinalScore(state)).toBe(state.score);
    expect(takeFinalScore(state)).toBeNull();
    step(state, 1);
    expect(takeFinalScore(state)).toBeNull();
    expect(takeFinalScore(createState(6))).toBeNull();
  });
});

describe('the board on screen', () => {
  it('finds the tile under a point', () => {
    const state = createState(1);
    expect(tileAt(state, 31, 31)).toBe(0);
    expect(tileAt(state, 31 + 110, 31)).toBe(1);
    expect(tileAt(state, 31, 31 + 110)).toBe(4);
    expect(tileAt(state, 10, 10)).toBe(-1);
    expect(tileAt(state, 600, 100)).toBe(-1);
  });
});

describe('isInteractiveTarget', () => {
  it('leaves keys on focused links, buttons, form fields and editable elements to them', () => {
    for (const tagName of ['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'a']) {
      expect(isInteractiveTarget({ tagName })).toBe(true);
    }
    expect(isInteractiveTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });

  it('lets the game handle keys when the page or the canvas has focus', () => {
    expect(isInteractiveTarget(null)).toBe(false);
    expect(isInteractiveTarget({ tagName: 'BODY' })).toBe(false);
    expect(isInteractiveTarget({ tagName: 'CANVAS', isContentEditable: false })).toBe(false);
    expect(isInteractiveTarget({})).toBe(false);
  });
});
