import { describe, expect, it } from 'vitest';
import { applyTheme, canvasFont, theme } from './theme';

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe('theme', () => {
  const { colors } = theme;

  it('keeps every text colour readable on the background and surface', () => {
    for (const name of ['text', 'muted', 'accent', 'danger', 'data', 'warning', 'neon'] as const) {
      expect(contrast(colors[name], colors.background), name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors[name], colors.surface), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps text readable on an accent button', () => {
    expect(contrast(colors.background, colors.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the original tokens and the 800 by 500 canvas', () => {
    for (const name of ['stripeA', 'stripeB', 'water', 'wood'] as const) {
      expect(colors[name]).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(theme.canvas).toEqual({ width: 800, height: 500 });
  });

  it('builds canvas fonts in the monospace family', () => {
    expect(canvasFont('title', 'bold')).toBe(`bold 32px ${theme.font.family}`);
    expect(canvasFont('small')).toBe(`normal 14px ${theme.font.family}`);
    expect(theme.font.family).toMatch(/monospace$/);
  });

  it('exposes every colour to CSS', () => {
    const set = new Map<string, string>();
    const root = { style: { setProperty: (k: string, v: string) => set.set(k, v) } };
    applyTheme(root as unknown as HTMLElement);
    for (const [name, value] of Object.entries(colors)) {
      expect(set.get(`--color-${name}`)).toBe(value);
    }
    expect(set.get('--font-family')).toBe(theme.font.family);
  });
});
