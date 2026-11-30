import { describe, expect, it } from 'vitest';
import {
  COMMANDS,
  DECK,
  DECK_RADIUS,
  ENEMY_RADIUS,
  LEVEL_EVERY,
  MAX_INTEGRITY,
  MAX_LEVEL,
  RELEASE_BUTTON,
  accuracyBonus,
  begin,
  chooseTarget,
  claimFinalScore,
  createState,
  enemySpeed,
  hitsReleaseButton,
  levelFor,
  maxTier,
  multiplier,
  pickCommand,
  releaseTarget,
  restart,
  spawnInterval,
  step,
  typeChar,
  type ConsoleCowboyState,
  type Enemy,
} from './game';

let id = 100;
function enemy(command: string, y: number, x: number = DECK.x): Enemy {
  return { id: id++, command, typed: 0, x, y, speed: 0 };
}

/** A round in play with the given constructs and no spawning. */
function playing(...enemies: Enemy[]): ConsoleCowboyState {
  const state = createState(() => 0);
  begin(state);
  state.enemies = enemies;
  state.spawnTimer = 1000;
  return state;
}

function typeAll(state: ConsoleCowboyState, text: string) {
  return [...text].map((char) => typeChar(state, char));
}

describe('console cowboy', () => {
  it('starts on the intro screen with full integrity and no score', () => {
    const state = createState();
    expect(state.phase).toBe('ready');
    expect(state.integrity).toBe(MAX_INTEGRITY);
    expect(state.score).toBe(0);
    expect(state.level).toBe(1);
  });

  it('ignores typing and time before the round begins', () => {
    const state = createState(() => 0);
    step(state, 5);
    expect(state.enemies).toHaveLength(0);
    expect(typeChar(state, 'p')).toBe('ignored');
    begin(state);
    expect(state.phase).toBe('playing');
  });

  describe('typing', () => {
    it('destroys a construct when its whole command is typed', () => {
      const state = playing(enemy('ping', 100));
      expect(typeAll(state, 'ping')).toEqual(['hit', 'hit', 'hit', 'destroyed']);
      expect(state.enemies).toHaveLength(0);
      expect(state.destroyed).toBe(1);
      expect(state.score).toBe(40);
      expect(state.targetId).toBeNull();
    });

    it('accepts capitals as their lowercase letter', () => {
      const state = playing(enemy('echo', 100));
      typeAll(state, 'ECHO');
      expect(state.destroyed).toBe(1);
    });

    it('counts a wrong key as an error, breaks the streak and keeps the lock', () => {
      const state = playing(enemy('sync', 100));
      typeAll(state, 'sy');
      expect(typeChar(state, 'x')).toBe('miss');
      expect(state.errors).toBe(1);
      expect(state.streak).toBe(0);
      expect(state.enemies[0].typed).toBe(2);
      typeAll(state, 'nc');
      expect(state.destroyed).toBe(1);
      expect(state.bestStreak).toBe(2);
    });

    it('counts a first key that matches no construct as an error', () => {
      const state = playing(enemy('ping', 100));
      expect(typeChar(state, 'z')).toBe('miss');
      expect(state.targetId).toBeNull();
      expect(state.errors).toBe(1);
    });

    it('ignores keys when nothing is on screen, and keys outside the commands', () => {
      const state = playing();
      expect(typeChar(state, 'p')).toBe('ignored');
      state.enemies = [enemy('ping', 100)];
      expect(typeChar(state, ' ')).toBe('ignored');
      expect(typeChar(state, '7')).toBe('ignored');
      expect(state.errors).toBe(0);
    });

    it('types hyphens and dots', () => {
      const state = playing(enemy('run.ghost-shell', 100));
      typeAll(state, 'run.ghost-shell');
      expect(state.destroyed).toBe(1);
      expect(state.errors).toBe(0);
    });

    it('drops the lock and the progress on release, without an error', () => {
      const state = playing(enemy('ping', 100), enemy('port', 50));
      typeAll(state, 'pi');
      releaseTarget(state);
      expect(state.targetId).toBeNull();
      expect(state.enemies.every((e) => e.typed === 0)).toBe(true);
      expect(state.errors).toBe(0);
    });

    it('puts the Release target button where taps can find it', () => {
      const b = RELEASE_BUTTON;
      expect(hitsReleaseButton(b.x + b.width / 2, b.y + b.height / 2)).toBe(true);
      expect(hitsReleaseButton(b.x, b.y)).toBe(true);
      expect(hitsReleaseButton(b.x - 1, b.y + 1)).toBe(false);
      expect(hitsReleaseButton(b.x + 1, b.y + b.height + 1)).toBe(false);
      expect(hitsReleaseButton(DECK.x, DECK.y)).toBe(false);
    });
  });

  describe('target selection', () => {
    it('locks onto the construct closest to the deck when first letters are shared', () => {
      const far = enemy('data-jack', 50);
      const near = enemy('deck-sync', 300);
      const state = playing(far, near);
      typeChar(state, 'd');
      expect(state.targetId).toBe(near.id);
    });

    it('keeps every key on the locked construct, even with a shared prefix', () => {
      const ping = enemy('ping', 300);
      const port = enemy('port', 50);
      const state = playing(ping, port);
      typeChar(state, 'p');
      expect(typeChar(state, 'o')).toBe('miss');
      expect(state.targetId).toBe(ping.id);
      expect(port.typed).toBe(0);
    });

    it('breaks a distance tie with the oldest construct', () => {
      const first = enemy('scan', 200, DECK.x - 100);
      const second = enemy('sync', 200, DECK.x + 100);
      expect(chooseTarget([second, first], 's')).toBe(first);
    });

    it('avoids first letters already on screen when picking a new command', () => {
      const taken = new Set(COMMANDS[0].map((c) => c[0]).filter((letter) => letter !== 'e'));
      expect(pickCommand(1, taken, () => 0.99)).toBe('echo');
    });

    it('still picks a command when every first letter is taken', () => {
      const taken = new Set('abcdefghijklmnopqrstuvwxyz');
      expect(COMMANDS[0]).toContain(pickCommand(1, taken, () => 0.5));
    });

    it('uses only lowercase letters, dots and hyphens, with no repeats', () => {
      const all = COMMANDS.flat();
      expect(new Set(all).size).toBe(all.length);
      for (const command of all) expect(command).toMatch(/^[a-z.-]+$/);
    });
  });

  describe('enemies and collisions', () => {
    it('spawns constructs over time at the top of the screen', () => {
      const state = createState(() => 0.5);
      begin(state);
      step(state, 0.5);
      expect(state.enemies).toHaveLength(1);
      expect(state.enemies[0].y).toBeLessThan(ENEMY_RADIUS);
      expect(state.enemies[0].speed).toBe(enemySpeed(1));
    });

    it('moves constructs towards the deck', () => {
      const e = { ...enemy('ping', 0, DECK.x - 200), speed: 100 };
      const state = playing(e);
      const before = Math.hypot(e.x - DECK.x, e.y - DECK.y);
      step(state, 1);
      expect(Math.hypot(e.x - DECK.x, e.y - DECK.y)).toBeCloseTo(before - 100);
    });

    it('damages integrity, breaks the streak and drops the lock when a construct reaches the deck', () => {
      const e = { ...enemy('ping', DECK.y - DECK_RADIUS - ENEMY_RADIUS - 5), speed: 100 };
      const state = playing(e, enemy('echo', 0));
      typeChar(state, 'p');
      step(state, 0.1);
      expect(state.integrity).toBe(MAX_INTEGRITY - 1);
      expect(state.streak).toBe(0);
      expect(state.targetId).toBeNull();
      expect(state.enemies.map((x) => x.command)).toEqual(['echo']);
    });

    it('ends the round when integrity runs out, and stops after that', () => {
      const state = playing(enemy('ping', DECK.y));
      state.integrity = 1;
      step(state, 0.01);
      expect(state.phase).toBe('over');
      expect(state.integrity).toBe(0);
      state.enemies = [enemy('echo', 100)];
      expect(typeChar(state, 'e')).toBe('ignored');
      step(state, 10);
      expect(state.enemies[0].y).toBe(100);
    });
  });

  describe('scoring', () => {
    it('scores 10 per character times the streak multiplier', () => {
      expect(multiplier(0)).toBe(1);
      expect(multiplier(9)).toBe(1);
      expect(multiplier(10)).toBe(2);
      expect(multiplier(1000)).toBe(5);
      const state = playing(enemy('cipher', 100));
      state.streak = 14;
      typeAll(state, 'cipher');
      expect(state.score).toBe(10 * 6 * 3);
    });

    it('adds an accuracy bonus of up to half the points when the round ends', () => {
      const state = playing(enemy('ping', 100));
      typeAll(state, 'ping');
      expect(accuracyBonus(state)).toBe(20);
      state.errors = 4;
      expect(accuracyBonus(state)).toBe(10);
      state.enemies = [enemy('echo', DECK.y)];
      state.integrity = 1;
      step(state, 0.01);
      expect(state.bonus).toBe(10);
      expect(state.score).toBe(50);
    });

    it('hands out the final score exactly once per finished round', () => {
      const state = playing(enemy('ping', DECK.y));
      expect(claimFinalScore(state)).toBeUndefined();
      state.integrity = 1;
      step(state, 0.01);
      expect(claimFinalScore(state)).toBe(0);
      step(state, 0.01);
      expect(claimFinalScore(state)).toBeUndefined();
    });

    it('starts a fresh round on restart, with its score not yet claimed', () => {
      const rng = () => 0.5;
      const state = createState(rng);
      begin(state);
      state.enemies = [enemy('ping', 100)];
      typeAll(state, 'ping');
      state.destroyed = LEVEL_EVERY;
      state.level = 2;
      state.enemies = [enemy('echo', DECK.y)];
      state.integrity = 1;
      step(state, 0.01);
      expect(state.phase).toBe('over');
      expect(claimFinalScore(state)).toBe(state.score);
      expect(state.score).toBeGreaterThan(0);

      const next = restart(state);
      expect(next).not.toBe(state);
      expect(next.phase).toBe('playing');
      expect(next.claimed).toBe(false);
      expect(next.score).toBe(0);
      expect(next.bonus).toBe(0);
      expect(next.streak).toBe(0);
      expect(next.correct).toBe(0);
      expect(next.errors).toBe(0);
      expect(next.destroyed).toBe(0);
      expect(next.level).toBe(1);
      expect(next.integrity).toBe(MAX_INTEGRITY);
      expect(next.enemies).toHaveLength(0);
      expect(next.targetId).toBeNull();
      expect(next.rng).toBe(rng);

      next.enemies = [enemy('echo', DECK.y)];
      next.integrity = 1;
      step(next, 0.01);
      expect(claimFinalScore(next)).toBe(0);
      expect(claimFinalScore(next)).toBeUndefined();
    });

    it('leaves a round that has not ended alone on restart', () => {
      const ready = createState();
      expect(restart(ready)).toBe(ready);
      const live = playing(enemy('ping', 100));
      typeChar(live, 'p');
      expect(restart(live)).toBe(live);
      expect(live.enemies[0].typed).toBe(1);
    });
  });

  describe('difficulty', () => {
    it('levels up every few constructs, up to the top level', () => {
      expect(levelFor(0)).toBe(1);
      expect(levelFor(LEVEL_EVERY - 1)).toBe(1);
      expect(levelFor(LEVEL_EVERY)).toBe(2);
      expect(levelFor(1000)).toBe(MAX_LEVEL);
    });

    it('raises the level as constructs are destroyed', () => {
      const state = playing();
      state.destroyed = LEVEL_EVERY - 1;
      state.enemies = [enemy('ping', 100)];
      typeAll(state, 'ping');
      expect(state.level).toBe(2);
    });

    it('spawns faster, moves faster and uses longer commands at higher levels', () => {
      for (let level = 1; level < MAX_LEVEL; level++) {
        expect(spawnInterval(level + 1)).toBeLessThanOrEqual(spawnInterval(level));
        expect(enemySpeed(level + 1)).toBeGreaterThan(enemySpeed(level));
        expect(maxTier(level + 1)).toBeGreaterThanOrEqual(maxTier(level));
      }
      expect(spawnInterval(MAX_LEVEL)).toBeGreaterThan(0);
      expect(maxTier(1)).toBe(0);
      expect(maxTier(MAX_LEVEL)).toBe(COMMANDS.length - 1);
      expect(COMMANDS[3]).toContain(pickCommand(MAX_LEVEL, new Set(), () => 0));
    });
  });
});
