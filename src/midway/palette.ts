import { theme } from '../carnival';

const { colors } = theme;

/**
 * The midway's night-street palette. The ink, neon reds, golds and cyans come
 * from the carnival theme; the smog, wet concrete, dark buildings and other
 * scenery shades only the map uses live here.
 */
export const palette = {
  sky: '#3b2a5c',
  skyHigh: colors.background,
  smog: '#4a3a6e',
  smogShade: '#2f2450',
  haze: '#ff4fd8',
  /** Laid over the whole street once it's drawn, so the evening reaches everything. */
  dusk: 'rgba(20, 10, 48, 0.4)',
  /** A lit bulb, and the soft light round it. */
  bulb: '#fff3b0',
  halo: 'rgba(255, 214, 120, 0.3)',
  neonPink: '#ff4fd8',
  neonBlue: '#5ef2ff',
  neonGreen: '#7dffb0',
  neonRed: colors.danger,
  neonGold: colors.accent,
  /** A screen's soft glow. */
  glowBlue: 'rgba(94, 242, 255, 0.28)',
  glowPink: 'rgba(255, 79, 216, 0.28)',
  rain: 'rgba(185, 169, 217, 0.35)',

  /** Wet concrete for the lots, darker asphalt for the streets. */
  concrete: '#4b4763',
  concreteDark: '#3c3854',
  concreteEdge: '#2a2640',
  concreteLight: '#565170',
  asphalt: '#2c2840',
  asphaltLine: '#c9b458',
  puddle: 'rgba(94, 242, 255, 0.16)',
  puddlePink: 'rgba(255, 79, 216, 0.16)',
  wall: '#3a3552',
  wallDark: '#2a2640',
  wallLight: '#4f4a6a',
  shadow: 'rgba(8, 4, 20, 0.35)',

  /** Dark buildings, lit windows and the metal they're bolted together with. */
  building: '#2f2a48',
  buildingShade: '#221e38',
  buildingTop: '#3d3760',
  window: '#ffd98a',
  windowOff: '#1a1630',
  red: colors.stripeA,
  redShade: '#b8283a',
  cream: colors.stripeB,
  creamShade: '#d8cfe8',
  gold: colors.accent,
  goldShade: '#e0a91c',
  blue: '#2b6ccc',
  blueShade: '#1f4a90',
  sky2: colors.water,
  purple: '#c084fc',
  metal: '#8c87a6',
  metalShade: '#625d80',
  metalDark: '#45405e',
  rust: '#7a4a3a',
  rustDark: '#5a3428',
  ink: colors.background,
  opening: '#120a26',
  closed: '#4a4566',
  closedShade: '#3a3552',
  muted: colors.muted,
  white: '#ffffff',

  skins: ['#f1c27d', '#c68642', '#8d5524', '#e0ac69', '#ffdbac'],
  hairs: ['#1b1035', '#3b2219', '#ff4fd8', '#5ef2ff', '#e6c35c'],
  shirts: ['#2a2a3e', '#3b2a4f', '#1f3a4a', colors.surface, '#4a2a3a', '#3a3a2a'],
  pants: ['#14101f', '#221a30', '#2a2a2a'],
  /** The colours neon signs, drones and cables blink in. */
  neons: ['#ff4fd8', '#5ef2ff', colors.accent, '#7dffb0', colors.danger],
} as const;
