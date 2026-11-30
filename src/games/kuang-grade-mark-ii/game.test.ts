import { describe, expect, it } from 'vitest';
import { theme } from '../../carnival';
import {
  BASE_SPEED,
  BLOCK_HITS,
  CLEAR_BONUS,
  EFFECT_SECONDS,
  HIT_POINTS,
  INTEGRITY,
  MAX_BOUNCE_ANGLE,
  MAX_SPEED,
  MAX_SUBSTEP,
  PADDLE,
  SLOW_FACTOR,
  WIDE_FACTOR,
  createLayer,
  createState,
  hitBlock,
  launch,
  movePaddleTo,
  paddleWidth,
  pressKey,
  projectileSpeed,
  reflectOffPaddle,
  releaseAllKeys,
  releaseKey,
  step,
  takeFinalScore,
  type Block,
  type BlockKind,
  type KuangState,
} from './game';

const { width: WIDTH, height: HEIGHT } = theme.canvas;

function block(kind: BlockKind, x = 380, y = 100): Block {
  return { x, y, width: 40, height: 20, kind, hits: BLOCK_HITS[kind] };
}

/** A state with the projectile in flight at (x, y), heading along (dx, dy). */
function flying(x: number, y: number, dx: number, dy: number, blocks: Block[]): KuangState {
  const state = createState();
  state.phase = 'playing';
  state.blocks = blocks;
  const length = Math.hypot(dx, dy);
  state.projectile = { x, y, dx: dx / length, dy: dy / length };
  return state;
}

describe('kuang grade mark ii', () => {
  it('starts on layer 1 with full integrity, the projectile resting on the bar', () => {
    const state = createState();
    expect(state.layer).toBe(1);
    expect(state.integrity).toBe(INTEGRITY);
    expect(state.score).toBe(0);
    expect(state.phase).toBe('ready');
    expect(state.blocks.length).toBeGreaterThan(0);
    step(state, 0.5);
    expect(state.projectile.x).toBe(state.paddleX);
    expect(state.projectile.y).toBeLessThan(PADDLE.y);
  });

  it('launches the projectile upwards once', () => {
    const state = createState();
    expect(launch(state)).toBe(true);
    expect(state.phase).toBe('playing');
    expect(state.projectile.dy).toBeLessThan(0);
    expect(launch(state)).toBe(false);
  });

  it('launches from where the bar is now, even before a step moves the projectile', () => {
    const state = createState();
    movePaddleTo(state, 100);
    expect(launch(state)).toBe(true);
    expect(state.projectile.x).toBe(100);
    expect(state.projectile.y).toBeLessThan(PADDLE.y);
    step(state, 0.01);
    expect(Math.abs(state.projectile.x - 100)).toBeLessThan(MAX_SUBSTEP);
  });

  it('has more and tougher ICE on deeper layers', () => {
    const kinds = (layer: number) => new Set(createLayer(layer).map((b) => b.kind));
    expect(kinds(1)).toEqual(new Set(['standard', 'widen', 'slow']));
    expect(kinds(2).has('armored')).toBe(true);
    expect(kinds(3).has('black')).toBe(true);
    expect(createLayer(3).length).toBeGreaterThan(createLayer(1).length);
    for (const b of createLayer(4)) {
      expect(b.hits).toBe(BLOCK_HITS[b.kind]);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(WIDTH);
    }
  });

  describe('block damage', () => {
    it('takes one hit per contact and scores every hit', () => {
      const state = createState();
      const armored = block('armored');
      state.blocks = [armored, block('standard', 0)];
      hitBlock(state, armored);
      expect(armored.hits).toBe(1);
      expect(state.blocks).toContain(armored);
      expect(state.score).toBe(HIT_POINTS);
      hitBlock(state, armored);
      expect(state.blocks).not.toContain(armored);
      expect(state.score).toBe(2 * HIT_POINTS);
    });

    it('needs three hits to break black ICE', () => {
      expect(BLOCK_HITS.black).toBe(3);
      expect(BLOCK_HITS.armored).toBe(2);
      expect(BLOCK_HITS.standard).toBe(1);
    });

    it('bounces the projectile back from a block it hits from below', () => {
      const target = block('armored', 380, 100);
      const state = flying(400, 140, 0, -1, [target, block('standard', 0, 0)]);
      step(state, 0.1);
      expect(target.hits).toBe(1);
      expect(state.projectile.dy).toBeGreaterThan(0);
      expect(state.projectile.y).toBeGreaterThan(120);
    });

    it('bounces sideways off the side of a block', () => {
      const target = block('armored', 380, 100);
      const state = flying(360, 110, 1, 0, [target, block('standard', 0, 0)]);
      step(state, 0.1);
      expect(target.hits).toBe(1);
      expect(state.projectile.dx).toBeLessThan(0);
    });
  });

  describe('collisions at speed', () => {
    it('never passes through a block, even at top speed in a long frame', () => {
      for (let layer = 1; layer <= 12; layer++) {
        const target = block('standard', 380, 100);
        const state = flying(400, 200, 0.2, -1, [target, block('black', 0, 0)]);
        state.layer = layer;
        let highest = state.projectile.y;
        for (let i = 0; i < 10; i++) {
          step(state, 0.05);
          highest = Math.min(highest, state.projectile.y);
        }
        expect(state.blocks, `layer ${layer}`).not.toContain(target);
        expect(highest, `layer ${layer}`).toBeGreaterThan(target.y + target.height);
      }
    });

    it('hits only the nearest of two stacked blocks in one frame', () => {
      const near = block('standard', 380, 130);
      const far = block('standard', 380, 104);
      const state = flying(400, 170, 0, -1, [near, far, block('black', 0, 0)]);
      state.layer = 12;
      step(state, 0.05);
      expect(state.blocks).not.toContain(near);
      expect(state.blocks).toContain(far);
    });

    it('gets faster on each layer, up to a limit', () => {
      const state = createState();
      const speeds = [1, 2, 3].map((layer) => {
        state.layer = layer;
        return projectileSpeed(state);
      });
      expect(speeds[0]).toBe(BASE_SPEED);
      expect(speeds[1]).toBeGreaterThan(speeds[0]);
      expect(speeds[2]).toBeGreaterThan(speeds[1]);
      state.layer = 100;
      expect(projectileSpeed(state)).toBe(MAX_SPEED);
    });

    it('bounces off the side and top walls', () => {
      const state = flying(WIDTH - 10, 300, 1, -1, [block('standard', 0, 0)]);
      step(state, 0.05);
      expect(state.projectile.dx).toBeLessThan(0);
      const top = flying(400, 10, 0, -1, [block('standard', 0, 400)]);
      step(top, 0.05);
      expect(top.projectile.dy).toBeGreaterThan(0);
    });
  });

  describe('paddle reflection', () => {
    it('sends the projectile straight up from the centre of the bar', () => {
      const state = createState();
      state.projectile = { x: state.paddleX, y: PADDLE.y, dx: 0, dy: 1 };
      reflectOffPaddle(state);
      expect(state.projectile.dx).toBeCloseTo(0);
      expect(state.projectile.dy).toBeCloseTo(-1);
    });

    it('angles the projectile towards the side of the bar it lands on', () => {
      const state = createState();
      const half = paddleWidth(state) / 2;
      state.projectile = { x: state.paddleX + half, y: PADDLE.y, dx: 0, dy: 1 };
      reflectOffPaddle(state);
      expect(state.projectile.dx).toBeCloseTo(Math.sin(MAX_BOUNCE_ANGLE));
      state.projectile = { x: state.paddleX - half * 2, y: PADDLE.y, dx: 0, dy: 1 };
      reflectOffPaddle(state);
      expect(state.projectile.dx).toBeCloseTo(-Math.sin(MAX_BOUNCE_ANGLE));
      expect(state.projectile.dy).toBeLessThan(0);
    });

    it('catches a falling projectile on the bar, even at top speed', () => {
      const state = flying(400, PADDLE.y - 30, 0, 1, [block('standard', 0, 0)]);
      state.layer = 100;
      state.paddleX = 400;
      step(state, 0.05);
      expect(state.projectile.dy).toBeLessThan(0);
      expect(state.integrity).toBe(INTEGRITY);
    });

    it('keeps the bar on screen', () => {
      const state = createState();
      movePaddleTo(state, -500);
      expect(state.paddleX).toBe(PADDLE.width / 2);
      movePaddleTo(state, WIDTH + 500);
      expect(state.paddleX).toBe(WIDTH - PADDLE.width / 2);
    });

    it('moves the bar with the keys', () => {
      const state = createState();
      const start = state.paddleX;
      pressKey(state, 'ArrowRight', 'right');
      step(state, 0.1);
      expect(state.paddleX).toBeCloseTo(start + PADDLE.speed * 0.1);
      releaseKey(state, 'ArrowRight');
      pressKey(state, 'KeyA', 'left');
      step(state, 0.1);
      expect(state.paddleX).toBeCloseTo(start);
    });

    it('keeps moving while one alias is held after another is released', () => {
      const state = createState();
      const start = state.paddleX;
      pressKey(state, 'ArrowLeft', 'left');
      pressKey(state, 'KeyA', 'left');
      releaseKey(state, 'KeyA');
      step(state, 0.1);
      expect(state.paddleX).toBeCloseTo(start - PADDLE.speed * 0.1);
    });

    it('stops the bar when every key is let go, as on losing focus', () => {
      const state = createState();
      pressKey(state, 'ArrowRight', 'right');
      pressKey(state, 'KeyA', 'left');
      releaseAllKeys(state);
      const before = state.paddleX;
      step(state, 0.1);
      expect(state.paddleX).toBe(before);
    });
  });

  describe('integrity', () => {
    it('loses one integrity when the projectile is missed, and rests it on the bar again', () => {
      const state = flying(100, HEIGHT - 5, 0, 1, [block('standard', 0, 0)]);
      state.paddleX = 600;
      step(state, 0.05);
      expect(state.integrity).toBe(INTEGRITY - 1);
      expect(state.phase).toBe('ready');
      expect(state.projectile.x).toBe(state.paddleX);
    });

    it('ends the round when integrity runs out', () => {
      const state = flying(100, HEIGHT - 5, 0, 1, [block('standard', 0, 0)]);
      state.paddleX = 600;
      state.integrity = 1;
      step(state, 0.05);
      expect(state.integrity).toBe(0);
      expect(state.phase).toBe('over');
      const score = state.score;
      step(state, 1);
      expect(state.score).toBe(score);
    });
  });

  describe('layers', () => {
    it('advances to the next layer and scores the clear when the last block breaks', () => {
      const last = block('standard', 380, 100);
      const state = flying(400, 140, 0, -1, [last]);
      state.effects.wide = 3;
      step(state, 0.1);
      expect(state.layer).toBe(2);
      expect(state.score).toBe(HIT_POINTS + CLEAR_BONUS);
      expect(state.blocks).toEqual(createLayer(2));
      expect(state.phase).toBe('ready');
      expect(state.effects).toEqual({ wide: 0, slow: 0 });
      expect(state.integrity).toBe(INTEGRITY);
    });

    it('scores more for clearing deeper layers', () => {
      const state = flying(400, 140, 0, -1, [block('standard', 380, 100)]);
      state.layer = 3;
      step(state, 0.1);
      expect(state.score).toBe(HIT_POINTS + 3 * CLEAR_BONUS);
    });
  });

  describe('effects', () => {
    it('widens the bar for a while when widening ICE breaks', () => {
      const state = createState();
      const widen = block('widen');
      state.blocks = [widen, block('standard', 0, 0)];
      hitBlock(state, widen);
      expect(state.effects.wide).toBe(EFFECT_SECONDS);
      expect(paddleWidth(state)).toBe(PADDLE.width * WIDE_FACTOR);
      step(state, EFFECT_SECONDS + 0.1);
      expect(state.effects.wide).toBe(0);
      expect(paddleWidth(state)).toBe(PADDLE.width);
    });

    it('slows the projectile for a while when slowing ICE breaks', () => {
      const state = createState();
      const slow = block('slow');
      state.blocks = [slow, block('standard', 0, 0)];
      hitBlock(state, slow);
      expect(state.effects.slow).toBe(EFFECT_SECONDS);
      expect(projectileSpeed(state)).toBe(BASE_SPEED * SLOW_FACTOR);
      step(state, EFFECT_SECONDS);
      expect(projectileSpeed(state)).toBe(BASE_SPEED);
    });

    it('starts no effect from standard or armored ICE', () => {
      const state = createState();
      const standard = block('standard');
      state.blocks = [standard, block('armored', 0, 0)];
      hitBlock(state, standard);
      expect(state.effects).toEqual({ wide: 0, slow: 0 });
    });
  });

  describe('final score', () => {
    it('gives the final score exactly once per finished round', () => {
      const state = createState();
      expect(takeFinalScore(state)).toBeUndefined();
      state.score = 230;
      state.phase = 'over';
      expect(takeFinalScore(state)).toBe(230);
      expect(takeFinalScore(state)).toBeUndefined();
      step(state, 0.1);
      expect(takeFinalScore(state)).toBeUndefined();
    });

    it('gives a fresh round its own final score', () => {
      const first = createState();
      first.phase = 'over';
      takeFinalScore(first);
      const next = createState();
      expect(next.scoreRecorded).toBe(false);
      next.phase = 'over';
      expect(takeFinalScore(next)).toBe(0);
    });
  });
});
