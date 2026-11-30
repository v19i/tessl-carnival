/**
 * The carnival's colours, fonts and sizes. Games draw with these rather than
 * their own values, so every booth on the midway looks like it belongs.
 *
 * The look is Neuromancer after dark: near-black surfaces, luminous lines,
 * monospace type and a little neon. Every text colour keeps at least 4.5:1
 * contrast on both `background` and `surface` (see theme.test.ts), so never
 * let a colour carry a signal on its own: pair it with text, a shape or a line.
 */
export const theme = {
  colors: {
    background: '#080c12',
    surface: '#131d2b',
    text: '#d9e4ed',
    /** Secondary text. A touch lighter than #738699 so small text stays readable. */
    muted: '#8a9bad',
    accent: '#00e5ff',
    danger: '#ff3355',
    /** Readouts and good news: hits, scores going up. */
    data: '#39ff88',
    /** Caution: running low, almost out of time. */
    warning: '#ffb000',
    /** Sparing highlights and glows. */
    neon: '#d946ef',
    // The original carnival tokens, kept so existing games and the midway's
    // scenery draw as before.
    stripeA: '#e63946',
    stripeB: '#fff8e7',
    water: '#5ec8f2',
    wood: '#8a5a3b',
  },
  font: {
    family:
      '"JetBrains Mono", "Cascadia Code", "Fira Code", "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace',
    small: 14,
    body: 18,
    title: 32,
  },
  radius: 12,
  canvas: {
    width: 800,
    height: 500,
  },
} as const;

/** Canvas font string, e.g. canvasFont('title') → 'bold 32px "JetBrains Mono", …'. */
export function canvasFont(size: 'small' | 'body' | 'title', weight: 'normal' | 'bold' = 'normal') {
  return `${weight} ${theme.font[size]}px ${theme.font.family}`;
}

/** Exposes the theme to CSS as custom properties, e.g. --color-accent. */
export function applyTheme(root: HTMLElement = document.documentElement) {
  for (const [name, value] of Object.entries(theme.colors)) {
    root.style.setProperty(`--color-${name}`, value);
  }
  root.style.setProperty('--font-family', theme.font.family);
  root.style.setProperty('--radius', `${theme.radius}px`);
}
