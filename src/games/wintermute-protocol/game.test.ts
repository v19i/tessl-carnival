import { describe, expect, it } from 'vitest';
import {
  BUTTONS,
  CODE_LENGTH,
  MAX_ATTEMPTS,
  actionForKey,
  addSymbol,
  attemptsLeft,
  buttonAt,
  compareGuess,
  createSecret,
  createState,
  pressButton,
  removeSymbol,
  scoreFor,
  submitGuess,
  validateGuess,
  type WintermuteState,
} from './game';

function stateWithSecret(secret: number[]): WintermuteState {
  const state = createState(() => 0);
  state.secret = secret;
  return state;
}

function guess(state: WintermuteState, symbols: number[]): boolean {
  for (const s of symbols) addSymbol(state, s);
  return submitGuess(state);
}

describe('wintermute protocol', () => {
  it('starts with no attempts, no score and an empty guess', () => {
    const state = createState(() => 0);
    expect(state.attempts).toHaveLength(0);
    expect(state.current).toHaveLength(0);
    expect(state.score).toBe(0);
    expect(state.phase).toBe('playing');
    expect(attemptsLeft(state)).toBe(MAX_ATTEMPTS);
  });

  it('builds the secret from the random source, allowing repeats', () => {
    const rolls = [0, 0.99, 0.5, 0];
    let i = 0;
    expect(createSecret(() => rolls[i++])).toEqual([0, 5, 3, 0]);
    expect(createSecret(() => 0.9999999)).toEqual([5, 5, 5, 5]);
  });

  describe('feedback', () => {
    it('counts exact matches as locked', () => {
      expect(compareGuess([0, 1, 2, 3], [0, 1, 2, 3])).toEqual({ locked: 4, drifting: 0 });
      expect(compareGuess([0, 1, 2, 3], [0, 4, 4, 3])).toEqual({ locked: 2, drifting: 0 });
    });

    it('counts right symbols in wrong places as drifting', () => {
      expect(compareGuess([0, 1, 2, 3], [3, 2, 1, 0])).toEqual({ locked: 0, drifting: 4 });
    });

    it('does not double count a symbol repeated in the guess', () => {
      expect(compareGuess([0, 1, 2, 3], [0, 0, 0, 0])).toEqual({ locked: 1, drifting: 0 });
      expect(compareGuess([0, 1, 2, 3], [1, 1, 1, 4])).toEqual({ locked: 1, drifting: 0 });
      expect(compareGuess([0, 1, 2, 3], [4, 0, 0, 4])).toEqual({ locked: 0, drifting: 1 });
    });

    it('does not double count a symbol repeated in the secret', () => {
      expect(compareGuess([0, 0, 1, 1], [0, 2, 2, 0])).toEqual({ locked: 1, drifting: 1 });
      expect(compareGuess([0, 0, 1, 1], [1, 1, 0, 0])).toEqual({ locked: 0, drifting: 4 });
      expect(compareGuess([5, 5, 5, 2], [2, 2, 5, 5])).toEqual({ locked: 1, drifting: 2 });
    });
  });

  describe('typing and validation', () => {
    it('refuses a guess that is too short, with a message', () => {
      const state = stateWithSecret([0, 1, 2, 3]);
      addSymbol(state, 0);
      expect(submitGuess(state)).toBe(false);
      expect(state.attempts).toHaveLength(0);
      expect(state.message).toMatch(/4 symbols/);
    });

    it('validates length and symbol range', () => {
      expect(validateGuess([0, 1, 2, 3])).toBeNull();
      expect(validateGuess([0, 1, 2])).not.toBeNull();
      expect(validateGuess([0, 1, 2, 6])).not.toBeNull();
      expect(validateGuess([0, 1, 2, -1])).not.toBeNull();
    });

    it('stops typing at the code length and ignores unknown symbols', () => {
      const state = stateWithSecret([0, 1, 2, 3]);
      for (let i = 0; i < CODE_LENGTH; i++) expect(addSymbol(state, 1)).toBe(true);
      expect(addSymbol(state, 1)).toBe(false);
      expect(state.current).toHaveLength(CODE_LENGTH);
      removeSymbol(state);
      expect(addSymbol(state, 9)).toBe(false);
      expect(state.current).toHaveLength(CODE_LENGTH - 1);
    });

    it('deletes the last symbol', () => {
      const state = stateWithSecret([0, 1, 2, 3]);
      addSymbol(state, 2);
      addSymbol(state, 4);
      expect(removeSymbol(state)).toBe(true);
      expect(state.current).toEqual([2]);
      removeSymbol(state);
      expect(removeSymbol(state)).toBe(false);
    });
  });

  describe('rounds', () => {
    it('records each sent guess with its feedback and clears the typed guess', () => {
      const state = stateWithSecret([0, 1, 2, 3]);
      expect(guess(state, [3, 1, 4, 4])).toBe(true);
      expect(state.attempts).toEqual([
        { guess: [3, 1, 4, 4], feedback: { locked: 1, drifting: 1 } },
      ]);
      expect(state.current).toEqual([]);
      expect(attemptsLeft(state)).toBe(MAX_ATTEMPTS - 1);
      expect(state.phase).toBe('playing');
    });

    it('wins when every symbol is locked, and scores the unused attempts', () => {
      const state = stateWithSecret([0, 1, 2, 3]);
      guess(state, [4, 4, 4, 4]);
      guess(state, [0, 1, 2, 3]);
      expect(state.phase).toBe('won');
      expect(state.score).toBe(100 + 50 * (MAX_ATTEMPTS - 2));
    });

    it('loses after the last attempt fails, scoring nothing', () => {
      const state = stateWithSecret([0, 1, 2, 3]);
      for (let i = 0; i < MAX_ATTEMPTS - 1; i++) guess(state, [5, 5, 5, 5]);
      expect(state.phase).toBe('playing');
      guess(state, [5, 5, 5, 5]);
      expect(state.phase).toBe('lost');
      expect(state.score).toBe(0);
    });

    it('wins on the last attempt for the minimum score', () => {
      const state = stateWithSecret([0, 1, 2, 3]);
      for (let i = 0; i < MAX_ATTEMPTS - 1; i++) guess(state, [5, 5, 5, 5]);
      guess(state, [0, 1, 2, 3]);
      expect(state.phase).toBe('won');
      expect(state.score).toBe(100);
    });

    it('ignores input once the round is over', () => {
      const state = stateWithSecret([0, 1, 2, 3]);
      guess(state, [0, 1, 2, 3]);
      expect(addSymbol(state, 0)).toBe(false);
      expect(removeSymbol(state)).toBe(false);
      expect(submitGuess(state)).toBe(false);
      expect(state.attempts).toHaveLength(1);
    });

    it('scores fewer attempts higher', () => {
      expect(scoreFor(true, 1)).toBe(550);
      expect(scoreFor(true, 1)).toBeGreaterThan(scoreFor(true, 5));
      expect(scoreFor(false, MAX_ATTEMPTS)).toBe(0);
    });
  });

  describe('controls', () => {
    it('maps keys 1 to 6, Backspace and Enter', () => {
      expect(actionForKey('1')).toEqual({ kind: 'symbol', symbol: 0 });
      expect(actionForKey('6')).toEqual({ kind: 'symbol', symbol: 5 });
      expect(actionForKey('7')).toBeUndefined();
      expect(actionForKey('0')).toBeUndefined();
      expect(actionForKey('Backspace')).toEqual({ kind: 'delete' });
      expect(actionForKey('Enter')).toEqual({ kind: 'send' });
      expect(actionForKey('a')).toBeUndefined();
    });

    it('finds the keypad button under a tap and presses it', () => {
      const state = stateWithSecret([0, 1, 2, 3]);
      for (const b of BUTTONS) {
        expect(buttonAt(b.x + b.w / 2, b.y + b.h / 2)).toBe(b);
      }
      expect(buttonAt(0, 0)).toBeUndefined();
      const symbolButton = BUTTONS[2];
      pressButton(state, symbolButton.action);
      expect(state.current).toEqual([2]);
    });
  });
});
