import { describe, expect, it } from 'vitest';
import { drawProp } from './render';
import { layoutMidway, type Prop } from './world';

/**
 * A stand-in for a 2D canvas context that keeps `globalAlpha` and notes the
 * alpha each fill, stroke or text was painted at. `save` and `restore` keep
 * the alpha too. Every other method does nothing.
 */
function stubContext(alpha: number) {
  const painted: number[] = [];
  const saved: number[] = [];
  const state = { globalAlpha: alpha };
  const paints = new Set(['fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'drawImage']);
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key as keyof typeof target];
      if (key === 'save') return () => saved.push(target.globalAlpha);
      if (key === 'restore') return () => (target.globalAlpha = saved.pop() ?? target.globalAlpha);
      if (key === 'getTransform') return () => ({});
      if (key === 'measureText') return () => ({ width: 10 });
      if (typeof key === 'string' && key.startsWith('create')) {
        return () => ({ addColorStop() {} });
      }
      return () => {
        if (paints.has(key as string)) painted.push(target.globalAlpha);
      };
    },
    set(target, key, value) {
      (target as Record<string | symbol, unknown>)[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, painted };
}

const props = layoutMidway(['water-cannon']).props;
// The billboard loads an image, which needs a browser.
const kinds = [...new Set(props.map((p: Prop) => p.kind))].filter((k) => k !== 'billboard');

describe('drawProp', () => {
  // The midway fades a prop in front of the player by drawing it at a lower
  // alpha. Nothing a prop draws, steam included, may lift itself out of that fade.
  it.each(kinds)('keeps the fade a %s is drawn with', (kind) => {
    const prop = props.find((p: Prop) => p.kind === kind);
    for (const t of [0, 0.7, 3.2]) {
      const { ctx, painted } = stubContext(0.4);
      drawProp(ctx, prop!, t);
      expect(painted.length).toBeGreaterThan(0);
      expect(Math.max(...painted)).toBeLessThanOrEqual(0.4);
      expect(ctx.globalAlpha).toBe(0.4);
    }
  });
});
