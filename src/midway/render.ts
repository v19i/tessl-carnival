import { canvasFont, theme } from '../carnival';
import bannerUrl from './aidevcon-banner.png';
import { palette } from './palette';
import {
  CART_KINDS,
  toScreen,
  type BoothSlot,
  type MidwayMap,
  type Point,
  type Prop,
  type Rect,
  type Walker,
} from './world';

/**
 * Flat, isometric vector drawing for the midway, in world pixels: a wet,
 * neon-lit black-market street at night. The caller sets up the canvas
 * transform for the camera and zoom.
 */

type Ctx = CanvasRenderingContext2D;
type Pt = readonly [number, number];

/** A tile position, `z` pixels above the ground, in world pixels. */
function at(x: number, y: number, z = 0): Pt {
  const s = toScreen(x, y);
  return [s.x, s.y - z];
}

function poly(ctx: Ctx, points: readonly Pt[], color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fill();
}

function oval(ctx: Ctx, x: number, y: number, rx: number, ry: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function stroke(ctx: Ctx, points: readonly Pt[], color: string, width: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.stroke();
}

const lerp = (a: number, b: number, s: number) => a + (b - a) * s;

/** A tile-aligned box, `z` pixels off the ground and `h` pixels tall. */
function box(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  d: number,
  z: number,
  h: number,
  top: string,
  left: string,
  right: string,
) {
  if (h > 0) {
    poly(
      ctx,
      [at(x, y + d, z), at(x + w, y + d, z), at(x + w, y + d, z + h), at(x, y + d, z + h)],
      left,
    );
    poly(
      ctx,
      [at(x + w, y + d, z), at(x + w, y, z), at(x + w, y, z + h), at(x + w, y + d, z + h)],
      right,
    );
  }
  poly(
    ctx,
    [at(x, y, z + h), at(x + w, y, z + h), at(x + w, y + d, z + h), at(x, y + d, z + h)],
    top,
  );
}

/**
 * Draws on a vertical plane facing down-left (parallel to the x axis), so
 * signs and wheels sit in the scene. Local x runs along the plane, local y down.
 */
function onPlane(ctx: Ctx, origin: Pt, paint: () => void) {
  ctx.save();
  ctx.transform(0.894, 0.447, 0, 1, origin[0], origin[1]);
  paint();
  ctx.restore();
}

/** Like onPlane, on a vertical plane facing down-right (parallel to the y axis). */
function onSide(ctx: Ctx, origin: Pt, paint: () => void) {
  ctx.save();
  ctx.transform(0.894, -0.447, 0, 1, origin[0], origin[1]);
  paint();
  ctx.restore();
}

/** A plain sign board with text, in plane-local coordinates centred on (0, 0). */
function signBoard(
  ctx: Ctx,
  text: string,
  width: number,
  height: number,
  colors: { board: string; edge: string; text: string },
  glow = false,
) {
  ctx.fillStyle = colors.edge;
  ctx.beginPath();
  ctx.roundRect(-width / 2 - 2, -height / 2 - 2, width + 4, height + 4, 4);
  ctx.fill();
  ctx.fillStyle = colors.board;
  ctx.beginPath();
  ctx.roundRect(-width / 2, -height / 2, width, height, 3);
  ctx.fill();
  if (glow) {
    ctx.strokeStyle = palette.gold;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  signText(ctx, text, width, height, colors.text);
}

/** A sign's text, shrunk to fit a board `width` by `height` centred on (0, 0). */
function signText(ctx: Ctx, text: string, width: number, height: number, color: string) {
  ctx.font = canvasFont('small', 'bold');
  const fit = Math.min(
    (height * 0.62) / theme.font.small,
    (width - 8) / ctx.measureText(text).width,
  );
  ctx.save();
  ctx.scale(fit, fit);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 1);
  ctx.restore();
}

/**
 * A neon sign: glowing tubes on a dark board, centred on (0, 0). `tube` is the
 * colour the text glows in and `frame` the colour of the tube round the edge.
 * With `glow`, a gold outline marks it as the one in reach.
 */
function neonSign(
  ctx: Ctx,
  text: string,
  width: number,
  height: number,
  tube: string = palette.neonPink,
  frame: string = palette.neonBlue,
  glow = false,
) {
  ctx.fillStyle = glow ? palette.gold : palette.metalDark;
  ctx.beginPath();
  ctx.roundRect(-width / 2 - 2, -height / 2 - 2, width + 4, height + 4, 4);
  ctx.fill();
  ctx.fillStyle = palette.ink;
  ctx.beginPath();
  ctx.roundRect(-width / 2, -height / 2, width, height, 3);
  ctx.fill();
  // Shadow blur is in device pixels, so scale it with the zoom.
  const m = ctx.getTransform();
  const blur = 4 * Math.hypot(m.a, m.b);
  ctx.save();
  ctx.shadowBlur = blur;
  ctx.shadowColor = frame;
  ctx.strokeStyle = frame;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(-width / 2 + 2, -height / 2 + 2, width - 4, height - 4, 2);
  ctx.stroke();
  ctx.shadowColor = tube;
  signText(ctx, text, width, height, tube);
  ctx.shadowBlur = blur / 4;
  signText(ctx, text, width, height, palette.bulb);
  ctx.restore();
  lit(ctx, () => ctx.rect(-width / 2 - 6, -height / 2 - 6, width + 12, height + 12));
}

// ── Lights ────────────────────────────────────────────────────────────────

/**
 * This frame's lights. Each one traces the part of the canvas it lit, and may
 * have a glow to paint again over the evening.
 */
const lights: { at: DOMMatrix; alpha: number; shape: () => void; glow?: () => void }[] = [];

/** Records a light just painted, for drawEvening to bring back up through the dusk. */
function lit(ctx: Ctx, shape: () => void, glow?: () => void) {
  lights.push({ at: ctx.getTransform(), alpha: ctx.globalAlpha, shape, glow });
}

/** A light bulb with a soft glow round it. Unlit bulbs are drawn dim, with no glow. */
function bulb(ctx: Ctx, x: number, y: number, r: number, on = true) {
  if (!on) return oval(ctx, x, y, r, r, palette.goldShade);
  const glow = () => oval(ctx, x, y, r * 2.6, r * 2.6, palette.halo);
  glow();
  oval(ctx, x, y, r, r, palette.bulb);
  lit(
    ctx,
    () => {
      ctx.moveTo(x + r, y);
      ctx.ellipse(x, y, r, r, 0, 0, Math.PI * 2);
    },
    glow,
  );
}

/** The frame as it was before the evening, so lit parts can be copied back. */
let daylight: HTMLCanvasElement | undefined;

/**
 * Night over the whole street: a dusk tint over everything drawn so
 * far, then the lights brought back up. Each light's glow is painted over the
 * tint, and the pixels each light lit are copied back from the frame before
 * the tint. Those pixels already show whatever was drawn in front of a light,
 * so a bulb behind something stays hidden.
 */
export function drawEvening(ctx: Ctx, width: number, height: number) {
  daylight ??= document.createElement('canvas');
  if (daylight.width !== width || daylight.height !== height) {
    daylight.width = width;
    daylight.height = height;
  }
  const before = daylight.getContext('2d');
  before?.clearRect(0, 0, width, height);
  before?.drawImage(ctx.canvas, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = palette.dusk;
  ctx.fillRect(0, 0, width, height);
  for (const light of lights) {
    if (!light.glow) continue;
    ctx.setTransform(light.at);
    ctx.globalAlpha = light.alpha;
    light.glow();
  }
  // A path keeps each point where the transform put it, so one clip covers
  // every light.
  ctx.beginPath();
  for (const light of lights) {
    ctx.setTransform(light.at);
    light.shape();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  if (before && lights.length) {
    ctx.clip();
    ctx.drawImage(daylight, 0, 0);
  }
  ctx.restore();
  lights.length = 0;
}

// ── Ground ────────────────────────────────────────────────────────────────

/** The world-pixel height of the horizon; the city runs off to it. */
export const HORIZON = -24;

function hash(x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function rectPoints(r: Rect, lift = 0): Pt[] {
  return [
    at(r.x, r.y, lift),
    at(r.x + r.w, r.y, lift),
    at(r.x + r.w, r.y + r.h, lift),
    at(r.x, r.y + r.h, lift),
  ];
}

/** Adds a closed outline to the current path, for lights that light a shape. */
function trace(ctx: Ctx, points: readonly Pt[]) {
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
}

/**
 * A patch of a vertical face running from ground point `a` to `b`: from `s0`
 * to `s1` of the way along it, and from `z0` to `z1` pixels up.
 */
function faceQuad(a: Point, b: Point, s0: number, s1: number, z0: number, z1: number): Pt[] {
  const p = (s: number, z: number) => at(lerp(a.x, b.x, s), lerp(a.y, b.y, s), z);
  return [p(s0, z0), p(s1, z0), p(s1, z1), p(s0, z1)];
}

/** A small coloured light with a glow round it, like a beacon or a lantern. */
function neonDot(ctx: Ctx, x: number, y: number, r: number, color: string, on = true) {
  if (!on) return oval(ctx, x, y, r, r, palette.metalDark);
  const glow = () => {
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * 0.3;
    oval(ctx, x, y, r * 2.8, r * 2.8, color);
    ctx.globalAlpha = alpha;
  };
  glow();
  oval(ctx, x, y, r, r, color);
  lit(
    ctx,
    () => {
      ctx.moveTo(x + r, y);
      ctx.ellipse(x, y, r, r, 0, 0, Math.PI * 2);
    },
    glow,
  );
}

/** The world-pixel box the pre-drawn ground layer covers. */
export function groundBounds(map: MidwayMap): Box {
  return {
    left: -map.height * 16 - 64,
    right: map.width * 16 + 64,
    top: -150,
    bottom: (map.width + map.height) * 8 + 4,
  };
}

/** The dark city round the street, filling the view from the horizon down. */
export function drawField(ctx: Ctx, view: Box) {
  ctx.fillStyle = palette.haze;
  ctx.fillRect(view.left, HORIZON, view.right - view.left, 2);
  ctx.fillStyle = palette.concreteEdge;
  ctx.fillRect(view.left, HORIZON + 2, view.right - view.left, Math.max(0, view.bottom - HORIZON));
}

/**
 * The most pixels the ground layer may use. Safari refuses canvases over
 * 16,777,216 pixels, and a long midway on a sharp screen would pass that.
 */
const MAX_GROUND_PIXELS = 16_000_000;

export interface GroundLayer {
  canvas: HTMLCanvasElement;
  /** Device pixels per world pixel the layer was drawn at. */
  scale: number;
}

/**
 * Draws the parts of the ground that never change (the wet concrete, the
 * streets and their puddles, the towers out past the wall and the wall's back
 * two sides) once, onto an off-screen canvas covering groundBounds(map). It
 * uses `scale` device pixels per world pixel, or less when that would make the
 * canvas too big, so its size stays bounded however long the midway grows.
 */
export function drawGroundLayer(map: MidwayMap, wanted: number): GroundLayer {
  const bounds = groundBounds(map);
  const area = (bounds.right - bounds.left) * (bounds.bottom - bounds.top);
  const scale = Math.min(wanted, Math.sqrt(MAX_GROUND_PIXELS / area));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((bounds.right - bounds.left) * scale);
  canvas.height = Math.ceil((bounds.bottom - bounds.top) * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(scale, 0, 0, scale, -bounds.left * scale, -bounds.top * scale);

  // Dark towers out past the wall, back to front.
  const towers: Point[] = [];
  for (let i = 0; i < map.width; i += 2) towers.push({ x: i + 0.2, y: -2.2 });
  for (let i = 2; i < map.height; i += 2) towers.push({ x: -2.2, y: i + 0.2 });
  towers
    .sort((a, b) => a.x + a.y - (b.x + b.y))
    .forEach((p, n) => {
      const h = 50 + hash(n, 3) * 70;
      building(ctx, p.x, p.y, 1.6, 1.6, h, n, { from: 6, share: 0.25, glow: false });
    });

  // Slabs of wet concrete inside the wall, a kerb above the streets.
  poly(ctx, rectPoints({ x: 0, y: 0, w: map.width, h: map.height }), palette.concrete);
  ctx.strokeStyle = palette.concreteDark;
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  for (let x = 1; x < map.width; x += 2) {
    const [a, b] = [at(x, 0), at(x, map.height)];
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
  }
  for (let y = 1; y < map.height; y += 2) {
    const [a, b] = [at(0, y), at(map.width, y)];
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
  }
  ctx.stroke();
  for (const path of map.paths) poly(ctx, rectPoints(path, 3), palette.concreteEdge);
  for (const path of map.paths) poly(ctx, rectPoints(path), palette.asphalt);

  // A dashed line down the middle of the avenue.
  ctx.strokeStyle = palette.asphaltLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = 8.3; y < map.height - 1; y += 1) {
    const [a, b] = [at(map.avenueX + 1, y), at(map.avenueX + 1, y + 0.4)];
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
  }
  ctx.stroke();

  // Cracks in the concrete, and puddles catching the neon.
  ctx.strokeStyle = palette.concreteEdge;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let y = 1; y < map.height - 1; y++) {
    for (let x = 1; x < map.width - 1; x++) {
      if (map.ground[y * map.width + x] !== 'lot' || hash(x, y) > 0.3) continue;
      const [px, py] = at(x + hash(x, y, 1), y + hash(x, y, 2));
      ctx.moveTo(px - 4, py - 1);
      ctx.lineTo(px - 1, py + 1);
      ctx.lineTo(px + 3, py - 1);
    }
  }
  ctx.stroke();
  for (let y = 1; y < map.height - 1; y++) {
    for (let x = 1; x < map.width - 1; x++) {
      if (hash(x, y, 4) > 0.14) continue;
      const [px, py] = at(x + 0.5, y + 0.5);
      const size = 6 + hash(x, y, 5) * 8;
      oval(ctx, px, py, size, size / 2, hash(x, y, 6) < 0.5 ? palette.puddle : palette.puddlePink);
    }
  }

  wall(ctx, { x: 0, y: 0, w: map.width, h: 1 });
  wall(ctx, { x: 0, y: 0, w: 1, h: map.height });
  return { canvas, scale };
}

interface BuildingOptions {
  /** How high the first row of windows starts, leaving room for doors and signs. */
  from?: number;
  /** Roughly how many windows are lit. */
  share?: number;
  /** Whether the lit windows shine through the evening. Off for the pre-drawn layer. */
  glow?: boolean;
}

/** A dark building on a tile footprint, with rows of windows, some of them lit. */
function building(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  d: number,
  h: number,
  seed: number,
  { from = 10, share = 0.35, glow = true }: BuildingOptions = {},
) {
  poly(ctx, rectPoints({ x: x + 0.3, y: y + 0.3, w, h: d }), palette.shadow);
  box(ctx, x, y, w, d, 0, h, palette.buildingTop, palette.building, palette.buildingShade);
  const faces = [
    { a: { x, y: y + d }, b: { x: x + w, y: y + d }, cols: Math.max(1, Math.round(w * 2.5)) },
    { a: { x: x + w, y: y + d }, b: { x: x + w, y }, cols: Math.max(1, Math.round(d * 2.5)) },
  ];
  const on: Pt[][] = [];
  const rows = Math.floor((h - from - 4) / 10);
  faces.forEach(({ a, b, cols }, f) => {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const z = from + r * 10;
        const quad = faceQuad(a, b, (c + 0.25) / cols, (c + 0.75) / cols, z, z + 5);
        const isLit = hash(c + f * 31, r, seed) < share;
        poly(ctx, quad, isLit ? palette.window : palette.windowOff);
        if (isLit) on.push(quad);
      }
    }
  });
  if (glow && on.length) lit(ctx, () => on.forEach((quad) => trace(ctx, quad)));
  box(
    ctx,
    x - 0.04,
    y - 0.04,
    w + 0.08,
    d + 0.08,
    h,
    2,
    palette.buildingTop,
    palette.metalDark,
    palette.metalDark,
  );
}

function wall(ctx: Ctx, area: Rect) {
  box(
    ctx,
    area.x + 0.15,
    area.y + 0.15,
    area.w - 0.3,
    area.h - 0.3,
    0,
    12,
    palette.wallLight,
    palette.wall,
    palette.wallDark,
  );
}

/** The wall's front two sides, which can stand in front of anything. */
export function drawFrontWall(ctx: Ctx, map: MidwayMap) {
  const h = map.height - 1;
  wall(ctx, { x: map.width - 1, y: 1, w: 1, h: map.height - 1 });
  wall(ctx, { x: 1, y: h, w: map.avenueX - 1, h: 1 });
  wall(ctx, { x: map.avenueX + 2, y: h, w: map.width - map.avenueX - 3, h: 1 });
}

// ── Buildings: the bar, towers, clinics, the arcade and the ad tower ───────

/** A glowing doorway on the face from `a` to `b`, from `s0` to `s1` along it. */
function doorway(ctx: Ctx, a: Point, b: Point, s0: number, s1: number, h: number, color: string) {
  poly(ctx, faceQuad(a, b, s0 - 0.03, s1 + 0.03, 0, h + 2), palette.metalDark);
  const door = faceQuad(a, b, s0, s1, 0, h);
  poly(ctx, door, color);
  lit(ctx, () => trace(ctx, door));
}

function bar(ctx: Ctx, prop: Prop, t: number) {
  const x = prop.x + 0.2;
  const y = prop.y + 0.2;
  const w = prop.w - 0.4;
  const d = prop.h - 0.4;
  building(ctx, x, y, w, d, 64, 7, { from: 32, share: 0.3 });
  const front = { a: { x, y: y + d }, b: { x: x + w, y: y + d } };
  doorway(ctx, front.a, front.b, 0.42, 0.58, 16, palette.window);
  // Steam from a vent on the roof.
  const vent = at(x + w * 0.7, y + d * 0.3, 66);
  box(
    ctx,
    x + w * 0.65,
    y + d * 0.25,
    0.25,
    0.25,
    64,
    6,
    palette.metal,
    palette.metalShade,
    palette.metalDark,
  );
  // Steam fades on top of whatever alpha the caller set, such as the fade
  // for a prop in front of the player.
  const alpha = ctx.globalAlpha;
  for (let i = 0; i < 3; i++) {
    const rise = (t * 0.4 + i / 3) % 1;
    ctx.globalAlpha = alpha * 0.25 * (1 - rise);
    oval(
      ctx,
      vent[0] + Math.sin(rise * 6 + i) * 3,
      vent[1] - 8 - rise * 22,
      4 + rise * 6,
      3 + rise * 4,
      palette.creamShade,
    );
  }
  ctx.globalAlpha = alpha;
  onPlane(ctx, at(x + w / 2, y + d + 0.02, 26), () =>
    neonSign(ctx, 'CHATSUBO', 64, 14, palette.neonBlue, palette.neonPink),
  );
  onSide(ctx, at(x + w + 0.02, y + d / 2, 46), () =>
    neonSign(ctx, 'BAR', 26, 11, palette.neonGold, palette.neonRed),
  );
}

/** Each tower's corporate advertisement, on the side facing the street. */
const TOWER_ADS = ['MIRAI CORP', 'ORBITAL', 'KUMO SYS'] as const;
const TOWER_HEIGHTS = [104, 92, 72] as const;

function tower(ctx: Ctx, prop: Prop, t: number) {
  const v = prop.variant % TOWER_ADS.length;
  const x = prop.x + 0.3;
  const y = prop.y + 0.3;
  const w = prop.w - 0.6;
  const d = prop.h - 0.6;
  const h = TOWER_HEIGHTS[v];
  building(ctx, x, y, w, d, h, 11 + v, { from: 14, share: 0.3 });
  doorway(ctx, { x, y: y + d }, { x: x + w, y: y + d }, 0.4, 0.6, 10, palette.glowBlue);
  // An antenna with a beacon on top.
  const base = at(x + w / 2, y + d / 2, h + 2);
  stroke(ctx, [base, [base[0], base[1] - 20]], palette.metal, 1.2);
  neonDot(ctx, base[0], base[1] - 21, 1.6, palette.neonRed, Math.sin(t * 3 + v) > 0);
  const tube = [palette.neonPink, palette.neonBlue, palette.neonGold][v];
  onSide(ctx, at(x + w + 0.02, y + d / 2, h - 24), () =>
    neonSign(ctx, TOWER_ADS[v], 72, 16, tube, palette.neons[(v + 3) % palette.neons.length]),
  );
}

const CLINIC_SIGNS = ['CLINIC', 'IMPLANTS'] as const;

/** A plus sign drawn in neon, centred on (0, 0). */
function neonCross(ctx: Ctx, size: number, color: string) {
  const arm = size / 3;
  const shape = () => {
    ctx.rect(-arm / 2, -size / 2, arm, size);
    ctx.rect(-size / 2, -arm / 2, size, arm);
  };
  const m = ctx.getTransform();
  ctx.save();
  ctx.shadowBlur = 5 * Math.hypot(m.a, m.b);
  ctx.shadowColor = color;
  ctx.fillStyle = color;
  ctx.beginPath();
  shape();
  ctx.fill();
  ctx.restore();
  lit(ctx, () => ctx.rect(-size / 2 - 3, -size / 2 - 3, size + 6, size + 6));
}

function clinic(ctx: Ctx, prop: Prop, t: number) {
  const v = prop.variant % CLINIC_SIGNS.length;
  const x = prop.x + 0.25;
  const y = prop.y + 0.25;
  const w = prop.w - 0.5;
  const d = prop.h - 0.5;
  building(ctx, x, y, w, d, 42, 23 + v, { from: 26, share: 0.5 });
  const front = { a: { x, y: y + d }, b: { x: x + w, y: y + d } };
  doorway(ctx, front.a, front.b, 0.18, 0.4, 14, palette.glowBlue);
  // A lit window with a surgeon's lamp in it.
  const window = faceQuad(front.a, front.b, 0.55, 0.85, 6, 16);
  poly(ctx, window, palette.neonGreen);
  lit(ctx, () => trace(ctx, window));
  const lamp = at(lerp(front.a.x, front.b.x, 0.7), y + d, 13);
  oval(ctx, lamp[0], lamp[1], 4, 1.6, palette.cream);
  onPlane(ctx, at(x + w / 2, y + d + 0.02, 22), () =>
    neonSign(ctx, CLINIC_SIGNS[v], 52, 10, palette.neonGreen, palette.neonBlue),
  );
  // A green cross over the roof, flickering now and then.
  const flicker = Math.sin(t * 13) > 0.92 ? palette.metalDark : palette.neonGreen;
  onPlane(ctx, at(x + w / 2, y + d / 2, 58), () => neonCross(ctx, 14, flicker));
}

function arcade(ctx: Ctx, prop: Prop, t: number) {
  const x = prop.x + 0.25;
  const y = prop.y + 0.25;
  const w = prop.w - 0.5;
  const d = prop.h - 0.5;
  building(ctx, x, y, w, d, 48, 31, { from: 32, share: 0.4 });
  const a = { x, y: y + d };
  const b = { x: x + w, y: y + d };
  poly(ctx, faceQuad(a, b, 0.08, 0.92, 0, 24), palette.opening);
  // A row of cabinets, their screens flickering.
  const cabinets = 5;
  const screens: Pt[][] = [];
  for (let i = 0; i < cabinets; i++) {
    const s0 = 0.12 + (i * 0.76) / cabinets;
    const s1 = s0 + 0.76 / cabinets - 0.04;
    poly(ctx, faceQuad(a, b, s0, s1, 0, 18), palette.metalDark);
    const screen = faceQuad(a, b, s0 + 0.02, s1 - 0.02, 9, 16);
    const phase = Math.floor(t * 2 + i * 1.7);
    poly(ctx, screen, palette.neons[(phase + i) % palette.neons.length]);
    screens.push(screen);
  }
  lit(ctx, () => screens.forEach((screen) => trace(ctx, screen)));
  onPlane(ctx, at(x + w / 2, y + d + 0.02, 34), () =>
    neonSign(ctx, 'ARCADE', 56, 13, palette.neonPink, palette.neonGold),
  );
  onSide(ctx, at(x + w + 0.02, y + d / 2, 26), () =>
    neonSign(ctx, 'OPEN ALL NIGHT', 60, 10, palette.neonBlue, palette.neonPink),
  );
}

/** The ad tower's slogans, one at a time. */
const AD_SLOGANS = ['MIRAI CORP', 'DREAM IN CHROME', 'NEW EYES TODAY'] as const;
const AD_SCREEN = { width: 104, height: 56, z: 104 };

function adTower(ctx: Ctx, prop: Prop, t: number) {
  const cx = prop.x + prop.w / 2;
  const cy = prop.y + prop.h / 2;
  const legs = [cx - 1.2, cx + 1.2];
  const base = at(cx, cy);
  oval(ctx, base[0] + 10, base[1] + 4, 44, 14, palette.shadow);
  for (const lx of legs) {
    box(
      ctx,
      lx - 0.1,
      cy - 0.1,
      0.2,
      0.2,
      0,
      AD_SCREEN.z,
      palette.metal,
      palette.metalShade,
      palette.metalDark,
    );
  }
  // Cross bracing between the legs.
  for (let z = 10; z < AD_SCREEN.z - 30; z += 22) {
    stroke(ctx, [at(legs[0], cy, z), at(legs[1], cy, z + 22)], palette.metalShade, 1);
    stroke(ctx, [at(legs[1], cy, z), at(legs[0], cy, z + 22)], palette.metalShade, 1);
  }
  onPlane(ctx, at(cx, cy, AD_SCREEN.z), () => {
    const { width, height } = AD_SCREEN;
    ctx.fillStyle = palette.metalDark;
    ctx.fillRect(-width / 2 - 3, -height / 2 - 3, width + 6, height + 6);
    ctx.fillStyle = palette.ink;
    ctx.fillRect(-width / 2, -height / 2, width, height);
    // Bands of colour sliding across the screen.
    ctx.save();
    ctx.beginPath();
    ctx.rect(-width / 2, -height / 2, width, height);
    ctx.clip();
    ctx.globalAlpha *= 0.5;
    for (let i = 0; i < 4; i++) {
      const slide = ((t * 18 + i * 31) % (width + 40)) - 40;
      ctx.fillStyle = palette.neons[i % palette.neons.length];
      ctx.fillRect(-width / 2 + slide, -height / 2 + 6 + i * 6, 40, 3);
    }
    ctx.restore();
    const slogan = AD_SLOGANS[Math.floor(t / 4) % AD_SLOGANS.length];
    ctx.save();
    ctx.translate(0, height / 4);
    signText(ctx, slogan, width, 22, palette.bulb);
    ctx.restore();
    lit(ctx, () => ctx.rect(-width / 2 - 3, -height / 2 - 3, width + 6, height + 6));
  });
}

// ── Street furniture ──────────────────────────────────────────────────────

const STALL_SIGNS = ['PARTS', 'SOFTWARE'] as const;

/** A black-market stall in a rusty container, with glowing goods on its shelves. */
function stall(ctx: Ctx, prop: Prop, t: number) {
  const v = prop.variant % STALL_SIGNS.length;
  const x = prop.x + 0.1;
  const y = prop.y + 0.15;
  const w = prop.w - 0.2;
  const d = 0.7;
  poly(ctx, rectPoints({ x: x + 0.25, y: y + 0.25, w, h: d }), palette.shadow);
  box(ctx, x, y, w, d, 0, 24, palette.metalDark, palette.rust, palette.rustDark);
  const a = { x, y: y + d };
  const b = { x: x + w, y: y + d };
  poly(ctx, faceQuad(a, b, 0.06, 0.94, 3, 18), palette.opening);
  // Shelves of chips and parts, blinking.
  const goods: Pt[] = [];
  for (let shelf = 0; shelf < 2; shelf++) {
    poly(ctx, faceQuad(a, b, 0.06, 0.94, 5 + shelf * 7, 6 + shelf * 7), palette.metalShade);
    for (let i = 0; i < 9; i++) {
      const p = at(lerp(a.x, b.x, 0.1 + i * 0.1), a.y, 8 + shelf * 7);
      const color = palette.neons[(i + shelf + v) % palette.neons.length];
      const on = Math.sin(t * 3 + i * 1.9 + shelf) > -0.6;
      oval(ctx, p[0], p[1], 1.4, 1.1, on ? color : palette.metalDark);
      if (on) goods.push(p);
    }
  }
  if (goods.length)
    lit(ctx, () =>
      goods.forEach(([gx, gy]) => {
        ctx.moveTo(gx + 1.4, gy);
        ctx.ellipse(gx, gy, 1.4, 1.1, 0, 0, Math.PI * 2);
      }),
    );
  // A tarp stretched over the front.
  poly(
    ctx,
    [
      at(x - 0.05, y + d, 24),
      at(x + w + 0.05, y + d, 24),
      at(x + w + 0.05, y + d + 0.35, 19),
      at(x - 0.05, y + d + 0.35, 19),
    ],
    v ? palette.blueShade : palette.redShade,
  );
  onPlane(ctx, at(x + w / 2, y + d / 2, 32), () =>
    neonSign(
      ctx,
      STALL_SIGNS[v],
      40,
      10,
      v ? palette.neonGreen : palette.neonGold,
      palette.neonPink,
    ),
  );
}

/** What each noodle cart's lantern and sign glow in. */
const CART_NEONS = [
  palette.neonRed,
  palette.neonGold,
  palette.neonPink,
  palette.neonGreen,
] as const;

function noodleCart(ctx: Ctx, prop: Prop, t: number) {
  const kind = prop.variant % CART_KINDS.length;
  const x = prop.x + 0.18;
  const y = prop.y + 0.3;
  const w = 0.64;
  const d = 0.45;
  const look = visitorLook(prop.x + prop.y);
  // The cook stands behind the cart.
  const cook = at(prop.x + 0.5, prop.y + 0.12);
  person(ctx, cook[0], cook[1], { ...look, shirt: palette.cream, cap: palette.cream });
  poly(ctx, rectPoints({ x: x + 0.15, y: y + 0.15, w, h: d }), palette.shadow);
  box(ctx, x, y, w, d, 5, 14, palette.metal, palette.redShade, palette.rustDark);
  const wheelAt = at(x + w * 0.3, y + d + 0.02, 5);
  oval(ctx, wheelAt[0], wheelAt[1], 4, 4, palette.metalDark);
  oval(ctx, wheelAt[0], wheelAt[1], 1.5, 1.5, palette.metal);
  // A pot on the counter, steaming.
  const pot = at(x + w * 0.35, y + d / 2, 19);
  box(
    ctx,
    x + w * 0.2,
    y + 0.1,
    0.25,
    0.25,
    19,
    5,
    palette.metalShade,
    palette.metal,
    palette.metalShade,
  );
  const alpha = ctx.globalAlpha;
  for (let i = 0; i < 3; i++) {
    const rise = (t * 0.6 + i / 3) % 1;
    ctx.globalAlpha = alpha * 0.35 * (1 - rise);
    oval(
      ctx,
      pot[0] + Math.sin(rise * 5 + i) * 2,
      pot[1] - 6 - rise * 16,
      2.5 + rise * 3,
      2 + rise * 2,
      palette.cream,
    );
  }
  ctx.globalAlpha = alpha;
  // A canopy on two poles, with a lantern hanging from it.
  for (const px of [x + 0.04, x + w - 0.04]) {
    const p = at(px, y + d, 19);
    stroke(ctx, [p, [p[0], p[1] - 16]], palette.metalShade, 1);
  }
  box(
    ctx,
    x - 0.06,
    y - 0.06,
    w + 0.12,
    d + 0.12,
    35,
    2,
    palette.redShade,
    palette.red,
    palette.redShade,
  );
  const lantern = at(x + w - 0.08, y + d + 0.05, 30);
  neonDot(ctx, lantern[0], lantern[1] + Math.sin(t * 1.5 + prop.x) * 0.6, 2.4, CART_NEONS[kind]);
  const sign = at(prop.x + 0.5, prop.y + 0.5, 46);
  onPlane(ctx, sign, () =>
    neonSign(ctx, CART_KINDS[kind].toUpperCase(), 32, 9, CART_NEONS[kind], palette.neonBlue),
  );
}

function checkpoint(ctx: Ctx, prop: Prop, t: number) {
  const x = prop.x + 0.15;
  const y = prop.y + 0.15;
  poly(ctx, rectPoints({ x: x + 0.2, y: y + 0.2, w: 0.7, h: 0.7 }), palette.shadow);
  box(ctx, x, y, 0.7, 0.7, 0, 26, palette.metalDark, palette.metal, palette.metalShade);
  const window = faceQuad({ x, y: y + 0.7 }, { x: x + 0.7, y: y + 0.7 }, 0.15, 0.85, 11, 21);
  poly(ctx, window, palette.glowBlue);
  lit(ctx, () => trace(ctx, window));
  box(
    ctx,
    x - 0.05,
    y - 0.05,
    0.8,
    0.8,
    26,
    3,
    palette.metalShade,
    palette.metalDark,
    palette.metalDark,
  );
  const beacon = at(x + 0.35, y + 0.35, 31);
  neonDot(ctx, beacon[0], beacon[1], 1.8, palette.neonRed, Math.sin(t * 4) > 0);
  onPlane(ctx, at(x + 0.35, y + 0.35, 40), () =>
    neonSign(ctx, 'ID CHECK', 30, 9, palette.neonBlue, palette.neonRed),
  );
}

function crates(ctx: Ctx, prop: Prop) {
  const x = prop.x + 0.15;
  const y = prop.y + 0.3;
  poly(ctx, rectPoints({ x: x + 0.1, y: y + 0.1, w: 0.7, h: 0.5 }), palette.shadow);
  box(ctx, x, y, 0.4, 0.4, 0, 9, palette.rust, palette.rust, palette.rustDark);
  box(
    ctx,
    x + 0.42,
    y + 0.05,
    0.3,
    0.35,
    0,
    7,
    palette.metal,
    palette.metalShade,
    palette.metalDark,
  );
  box(ctx, x + 0.05, y + 0.05, 0.3, 0.3, 9, 7, palette.metalShade, palette.metalDark, palette.ink);
}

function vendingMachine(ctx: Ctx, prop: Prop, t: number) {
  const x = prop.x + 0.3;
  const y = prop.y + 0.35;
  const color = palette.neons[(prop.x + prop.y) % palette.neons.length];
  poly(ctx, rectPoints({ x: x + 0.15, y: y + 0.15, w: 0.4, h: 0.35 }), palette.shadow);
  box(ctx, x, y, 0.4, 0.35, 0, 26, palette.metalShade, palette.metal, palette.metalDark);
  const front = { a: { x, y: y + 0.35 }, b: { x: x + 0.4, y: y + 0.35 } };
  const panel = faceQuad(front.a, front.b, 0.1, 0.65, 8, 23);
  poly(ctx, panel, Math.sin(t * 9 + prop.x) > 0.97 ? palette.metalDark : color);
  lit(ctx, () => trace(ctx, panel));
  poly(ctx, faceQuad(front.a, front.b, 0.72, 0.9, 12, 20), palette.ink);
  poly(ctx, faceQuad(front.a, front.b, 0.1, 0.9, 2, 5), palette.ink);
}

/** How high a street lamp's head is. */
const LAMP_HEIGHT = 46;

function lamp(ctx: Ctx, prop: Prop) {
  const c = at(prop.x + 0.5, prop.y + 0.5);
  const color = palette.neons[(prop.x * 3 + prop.y) % palette.neons.length];
  // A pool of light on the wet ground.
  const pool = () => {
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * 0.18;
    oval(ctx, c[0] + 8, c[1] + 1, 18, 7, color);
    ctx.globalAlpha = alpha;
  };
  pool();
  lit(ctx, () => undefined, pool);
  poly(
    ctx,
    [
      [c[0] - 1.3, c[1]],
      [c[0] + 1.3, c[1]],
      [c[0] + 1.3, c[1] - LAMP_HEIGHT],
      [c[0] - 1.3, c[1] - LAMP_HEIGHT],
    ],
    palette.metalShade,
  );
  stroke(
    ctx,
    [
      [c[0], c[1] - LAMP_HEIGHT],
      [c[0] + 8, c[1] - LAMP_HEIGHT - 2],
    ],
    palette.metalShade,
    2,
  );
  // A neon tube running up the post.
  const tube = () => ctx.rect(c[0] - 0.8, c[1] - 30, 1.6, 22);
  ctx.fillStyle = color;
  ctx.beginPath();
  tube();
  ctx.fill();
  lit(ctx, tube);
  neonDot(ctx, c[0] + 8, c[1] - LAMP_HEIGHT, 2.4, palette.bulb);
}

/** How high the top of a cable pole is. */
const POLE_HEIGHT = 44;

function cablePole(ctx: Ctx, prop: Prop) {
  const [x, y] = at(prop.x + 0.5, prop.y + 0.5);
  oval(ctx, x + 2, y + 1, 4, 1.6, palette.shadow);
  poly(
    ctx,
    [
      [x - 1.4, y],
      [x + 1.4, y],
      [x + 1.4, y - POLE_HEIGHT - 2],
      [x - 1.4, y - POLE_HEIGHT - 2],
    ],
    palette.metalDark,
  );
  stroke(
    ctx,
    [
      [x - 6, y - POLE_HEIGHT + 2],
      [x + 6, y - POLE_HEIGHT - 2],
    ],
    palette.metalShade,
    1.6,
  );
  for (const dx of [-5, 5]) oval(ctx, x + dx, y - POLE_HEIGHT - dx / 3, 1.2, 1.2, palette.cream);
  // A junction box, with a status light.
  box(
    ctx,
    prop.x + 0.4,
    prop.y + 0.4,
    0.2,
    0.2,
    18,
    8,
    palette.metal,
    palette.metalShade,
    palette.metalDark,
  );
}

/** Cables slung between the poles, hung with lanterns, skipping any outside the view. */
export function drawCables(ctx: Ctx, map: MidwayMap, t: number, view: Box) {
  map.cables.forEach(([a, b], n) => {
    const p = at(a.x + 0.5, a.y + 0.5, POLE_HEIGHT);
    const q = at(b.x + 0.5, b.y + 0.5, POLE_HEIGHT);
    if (Math.max(p[0], q[0]) < view.left - 8 || Math.min(p[0], q[0]) > view.right + 8) return;
    if (Math.max(p[1], q[1]) + 24 < view.top || Math.min(p[1], q[1]) > view.bottom) return;
    const sag = Math.hypot(q[0] - p[0], q[1] - p[1]) * 0.14;
    for (const [dx, dy, extra] of [
      [-5, 2, 1],
      [5, -2, 1.4],
    ] as const) {
      const points: Pt[] = [];
      const count = 10;
      for (let i = 0; i <= count; i++) {
        const s = i / count;
        points.push([
          lerp(p[0], q[0], s) + dx,
          lerp(p[1], q[1], s) + dy + 4 * sag * extra * s * (1 - s),
        ]);
      }
      stroke(ctx, points, palette.ink, 0.8);
    }
    // A few lanterns along the lower cable, swaying a little.
    for (let i = 1; i <= 3; i++) {
      const s = i / 4;
      const sway = Math.sin(t * 1.6 + i + n) * 0.8;
      const lx = lerp(p[0], q[0], s) - 5 + sway;
      const ly = lerp(p[1], q[1], s) + 2 + 4 * sag * s * (1 - s) + 4;
      stroke(
        ctx,
        [
          [lx - sway, ly - 4],
          [lx, ly],
        ],
        palette.ink,
        0.6,
      );
      const color = palette.neons[(i + n) % palette.neons.length];
      neonDot(ctx, lx, ly + 1.5, 1.6, color, Math.sin(t * 2.5 + i * 2.1 + n) > -0.8);
    }
  });
}

/** How high a billboard's sign stands, to the bottom of its board. */
const BILLBOARD_HEIGHT = 40;

/**
 * The billboard's sign, in plane-local pixels: the banner plus its neon frame.
 * The board keeps the banner image's shape, 4 by 1.
 */
const BILLBOARD_SIGN = { width: 144, height: 36, frame: 3 };

let banner: HTMLImageElement | undefined;

/** The AI DevCon banner, loaded the first time the billboard is drawn. */
function bannerImage(): HTMLImageElement {
  if (!banner) {
    banner = new Image();
    banner.src = bannerUrl;
  }
  return banner;
}

/** Where a billboard's posts stand, and the point its sign is centred on. */
function billboardFrame(prop: Prop) {
  const y = prop.y + 0.5;
  const left = prop.x + 0.35;
  const right = prop.x + prop.w - 0.35;
  return { y, left, right, centre: at((left + right) / 2, y, BILLBOARD_HEIGHT + 18) };
}

/**
 * The screen box a billboard covers, sign and posts, for clicks and fading.
 * The sign sits on a slanted plane (see onPlane), so its corners are mapped
 * with the same 0.894 and 0.447 factors.
 */
function billboardBounds(prop: Prop): Box {
  const { y, left, right, centre } = billboardFrame(prop);
  const halfWidth = BILLBOARD_SIGN.width / 2 + BILLBOARD_SIGN.frame;
  const halfHeight = BILLBOARD_SIGN.height / 2 + BILLBOARD_SIGN.frame;
  const feet = [at(left, y), at(right, y)];
  return {
    left: Math.min(centre[0] - 0.894 * halfWidth, ...feet.map((p) => p[0])),
    right: Math.max(centre[0] + 0.894 * halfWidth, ...feet.map((p) => p[0])),
    top: centre[1] - 0.447 * halfWidth - halfHeight,
    bottom: Math.max(centre[1] + 0.447 * halfWidth + halfHeight, ...feet.map((p) => p[1])),
  };
}

/** The AI DevCon billboard: the event banner, framed in neon, on two posts. Clicking it opens the event page. */
function billboard(ctx: Ctx, prop: Prop, t: number) {
  const { y, left, right, centre } = billboardFrame(prop);
  poly(
    ctx,
    rectPoints({ x: prop.x + 0.3, y: prop.y + 0.4, w: prop.w - 0.4, h: 0.5 }),
    palette.shadow,
  );
  for (const px of [left, right]) {
    box(
      ctx,
      px - 0.07,
      y - 0.07,
      0.14,
      0.14,
      0,
      BILLBOARD_HEIGHT + 12,
      palette.metal,
      palette.metalShade,
      palette.metalDark,
    );
  }
  onPlane(ctx, centre, () => {
    const { width, height, frame } = BILLBOARD_SIGN;
    ctx.fillStyle = palette.neonPink;
    ctx.beginPath();
    ctx.roundRect(
      -width / 2 - frame,
      -height / 2 - frame,
      width + frame * 2,
      height + frame * 2,
      5,
    );
    ctx.fill();
    ctx.fillStyle = palette.ink;
    ctx.beginPath();
    ctx.roundRect(-width / 2, -height / 2, width, height, 3);
    ctx.fill();
    // Until the banner loads, the board stays plain.
    const image = bannerImage();
    if (image.complete && image.naturalWidth > 0) {
      ctx.save();
      ctx.clip();
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, -width / 2, -height / 2, width, height);
      ctx.restore();
    }
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = Math.sin(t * 4 - i * 0.7) > 0 ? palette.neonBlue : palette.metalDark;
      ctx.beginPath();
      ctx.arc(-width / 2 + 4 + i * ((width - 8) / 11), -height / 2 - 1.5, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    lit(ctx, () =>
      ctx.rect(-width / 2 - frame, -height / 2 - frame, width + frame * 2, height + frame * 2),
    );
  });
}

// ── Booths ────────────────────────────────────────────────────────────────

/** Each open booth's neon, and the colour its screens glow. */
const BOOTH_SCHEMES = [
  { neon: palette.neonBlue, frame: palette.neonPink, screen: palette.glowBlue },
  { neon: palette.neonPink, frame: palette.neonBlue, screen: palette.glowPink },
  { neon: palette.neonGold, frame: palette.neonRed, screen: palette.glowBlue },
  { neon: palette.neonGreen, frame: palette.neonPink, screen: palette.glowPink },
] as const;

const BOOTH_WALL = 34;
/** How far above a booth's footprint its sign hangs. */
export const BOOTH_SIGN_HEIGHT = BOOTH_WALL + 22;

/** A neon diamond over an open booth's sign. */
function beacon(ctx: Ctx, r: number, color: string) {
  const shape = () => {
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.7, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.7, 0);
    ctx.closePath();
  };
  const m = ctx.getTransform();
  ctx.save();
  ctx.shadowBlur = 4 * Math.hypot(m.a, m.b);
  ctx.shadowColor = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  shape();
  ctx.stroke();
  ctx.restore();
  lit(ctx, () => ctx.rect(-r - 2, -r - 2, r * 2 + 4, r * 2 + 4));
}

/**
 * A booth: a dark kiosk with a terminal behind each counter and the game's
 * name in neon over it. Booths with no game yet have their shutters down and
 * an unlit sign.
 */
function booth(ctx: Ctx, slot: BoothSlot, name: string, t: number, glow: boolean) {
  const open = slot.gameId !== undefined;
  const scheme = BOOTH_SCHEMES[slot.index % BOOTH_SCHEMES.length];
  const x0 = slot.x + 0.15;
  const y0 = slot.y + 0.15;
  const s = 1.7;
  const x1 = x0 + s;
  const y1 = y0 + s;
  const wall = BOOTH_WALL;

  poly(ctx, rectPoints({ x: x0 + 0.35, y: y0 + 0.35, w: s, h: s }), palette.shadow);
  box(
    ctx,
    x0,
    y0,
    s,
    s,
    0,
    wall,
    palette.buildingTop,
    open ? palette.building : palette.closed,
    open ? palette.buildingShade : palette.closedShade,
  );

  // A window and counter on both faces we can see.
  const windows = [
    { a: { x: x0 + 0.15, y: y1 }, b: { x: x1 - 0.15, y: y1 }, out: { x: 0, y: 1 } },
    { a: { x: x1, y: y1 - 0.15 }, b: { x: x1, y: y0 + 0.15 }, out: { x: 1, y: 0 } },
  ];
  const glowing: Pt[][] = [];
  windows.forEach(({ a, b, out }, side) => {
    const opening = faceQuad(a, b, 0, 1, 9, wall - 7);
    poly(ctx, opening, palette.opening);
    if (open) {
      // A terminal screen, with a line of light scrolling down it.
      const screen = faceQuad(a, b, 0.2, 0.8, 12, wall - 10);
      poly(ctx, screen, scheme.screen);
      const scan = (t * 0.8 + side * 0.5 + slot.index * 0.3) % 1;
      const z = lerp(wall - 11, 12, scan);
      poly(ctx, faceQuad(a, b, 0.2, 0.8, z, z + 1.2), scheme.neon);
      glowing.push(screen);
    } else {
      // Shutters down.
      for (let i = 0; i < 4; i++) {
        const z = 9 + i * 4.5;
        poly(ctx, faceQuad(a, b, 0, 1, z, z + 3.2), palette.metalShade);
      }
    }
    const lip = 0.14;
    const aOut = { x: a.x + out.x * lip, y: a.y + out.y * lip };
    const bOut = { x: b.x + out.x * lip, y: b.y + out.y * lip };
    poly(
      ctx,
      [at(a.x, a.y, 9), at(b.x, b.y, 9), at(bOut.x, bOut.y, 9), at(aOut.x, aOut.y, 9)],
      palette.metal,
    );
    poly(
      ctx,
      [at(aOut.x, aOut.y, 9), at(bOut.x, bOut.y, 9), at(bOut.x, bOut.y, 7), at(aOut.x, aOut.y, 7)],
      palette.metalDark,
    );
  });

  // The roof, with a neon strip round its edge on open booths.
  box(
    ctx,
    x0 - 0.06,
    y0 - 0.06,
    s + 0.12,
    s + 0.12,
    wall,
    3,
    palette.metalShade,
    palette.metalDark,
    palette.metalDark,
  );
  if (open) {
    const edges = [
      faceQuad(
        { x: x0 - 0.06, y: y1 + 0.06 },
        { x: x1 + 0.06, y: y1 + 0.06 },
        0,
        1,
        wall,
        wall + 1.4,
      ),
      faceQuad(
        { x: x1 + 0.06, y: y1 + 0.06 },
        { x: x1 + 0.06, y: y0 - 0.06 },
        0,
        1,
        wall,
        wall + 1.4,
      ),
    ];
    for (const edge of edges) poly(ctx, edge, scheme.neon);
    glowing.push(...edges);
  }
  if (glowing.length) lit(ctx, () => glowing.forEach((quad) => trace(ctx, quad)));

  // The sign on the roof, with the game's name on it.
  const signAt = at(x0 + s / 2, y0 + s / 2, BOOTH_SIGN_HEIGHT - 6);
  onPlane(ctx, signAt, () => {
    ctx.fillStyle = palette.metalDark;
    ctx.fillRect(-20, 2, 2, 12);
    ctx.fillRect(18, 2, 2, 12);
    if (open) {
      ctx.save();
      ctx.translate(0, -18);
      beacon(ctx, 8, scheme.neon);
      ctx.restore();
      neonSign(ctx, name, 60, 16, scheme.neon, scheme.frame, glow);
    } else {
      signBoard(
        ctx,
        name,
        60,
        16,
        { board: palette.closed, edge: palette.closedShade, text: palette.creamShade },
        glow,
      );
    }
  });
}

// ── Bounds, for clicks and for fading things in front of the player ───────

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The screen box a booth and its sign are drawn in. */
export function boothBounds(slot: BoothSlot): Box {
  const c = toScreen(slot.x + 1, slot.y + 1);
  return { left: c.x - 32, right: c.x + 32, top: c.y - BOOTH_SIGN_HEIGHT - 30, bottom: c.y + 18 };
}

const PROP_HEIGHTS: Record<Prop['kind'], number> = {
  bar: 84,
  tower: 132,
  clinic: 70,
  'ad-tower': 150,
  arcade: 60,
  stall: 40,
  'noodle-cart': 54,
  checkpoint: 46,
  crates: 20,
  'vending-machine': 30,
  lamp: LAMP_HEIGHT + 8,
  'cable-pole': 0,
  billboard: BILLBOARD_HEIGHT + 40,
};

/** Roughly the screen box a prop is drawn in. */
export function propBounds(prop: Prop): Box {
  if (prop.kind === 'billboard') return billboardBounds(prop);
  const c = toScreen(prop.x + prop.w / 2, prop.y + prop.h / 2);
  const half = ((prop.w + prop.h) * 16) / 2;
  const footprint = ((prop.w + prop.h) * 8) / 2;
  return {
    left: c.x - half,
    right: c.x + half,
    top: c.y - footprint - PROP_HEIGHTS[prop.kind],
    bottom: c.y + footprint,
  };
}

// ── People ────────────────────────────────────────────────────────────────

function person(
  ctx: Ctx,
  x: number,
  y: number,
  look: Look,
  options: { swing?: number; back?: boolean; dir?: number; player?: boolean; t?: number } = {},
) {
  const swing = options.swing ?? 0;
  const dir = options.dir ?? 1;
  oval(ctx, x, y, 5, 2, palette.shadow);
  if (options.player) {
    ctx.strokeStyle = palette.gold;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(x, y, 8, 3.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  stroke(
    ctx,
    [
      [x - 1.6, y - 8],
      [x - 1.6 + swing * 1.6, y - 1],
    ],
    look.pants,
    2.6,
  );
  stroke(
    ctx,
    [
      [x + 1.6, y - 8],
      [x + 1.6 - swing * 1.6, y - 1],
    ],
    look.pants,
    2.6,
  );
  ctx.fillStyle = look.shirt;
  ctx.beginPath();
  ctx.roundRect(x - 4, y - 16.5, 8, 9.5, 3);
  ctx.fill();
  stroke(
    ctx,
    [
      [x - 4, y - 15],
      [x - 5 - swing, y - 9],
    ],
    look.skin,
    2,
  );
  stroke(
    ctx,
    [
      [x + 4, y - 15],
      [x + 5 + swing, y - 9],
    ],
    look.skin,
    2,
  );
  oval(ctx, x, y - 20.5, 4, 4, look.skin);
  ctx.fillStyle = look.hair;
  ctx.beginPath();
  if (options.back) ctx.arc(x, y - 20.8, 4.2, 0, Math.PI * 2);
  else ctx.arc(x, y - 21, 4.2, Math.PI * 1.05, Math.PI * 1.95);
  ctx.fill();
  if (!options.back) {
    oval(ctx, x - 1.5 + dir, y - 20.3, 0.6, 0.7, palette.ink);
    oval(ctx, x + 1.5 + dir, y - 20.3, 0.6, 0.7, palette.ink);
  }
  if (look.cap) {
    ctx.fillStyle = look.cap;
    ctx.beginPath();
    ctx.arc(x, y - 22, 4.4, Math.PI, Math.PI * 2);
    ctx.fill();
    if (!options.back)
      poly(
        ctx,
        [
          [x, y - 22.5],
          [x + dir * 7, y - 22.5],
          [x + dir * 7, y - 21.3],
          [x, y - 21.3],
        ],
        look.cap,
      );
  }
  if (options.player) {
    const hop = Math.sin((options.t ?? 0) * 5) * 1.5;
    poly(
      ctx,
      [
        [x - 4, y - 34 + hop],
        [x + 4, y - 34 + hop],
        [x, y - 29 + hop],
      ],
      palette.gold,
    );
  }
}

export interface Look {
  skin: string;
  hair: string;
  shirt: string;
  pants: string;
  cap?: string;
}

export function visitorLook(n: number): Look {
  return {
    skin: palette.skins[n % palette.skins.length],
    hair: palette.hairs[(n * 3 + 1) % palette.hairs.length],
    shirt: palette.shirts[(n * 2 + 1) % palette.shirts.length],
    pants: palette.pants[n % palette.pants.length],
  };
}

export const PLAYER_LOOK: Look = {
  skin: palette.skins[0],
  hair: palette.hairs[0],
  shirt: palette.red,
  pants: palette.pants[0],
  cap: palette.gold,
};

export function drawWalker(ctx: Ctx, walker: Walker, look: Look, player = false, t = 0) {
  const p = toScreen(walker.x, walker.y);
  const swing = walker.walking ? Math.sin(walker.stride * Math.PI * 2.2) : 0;
  person(ctx, p.x, p.y, look, {
    swing,
    back: walker.facing === 'back',
    dir: walker.flipped ? -1 : 1,
    player,
    t,
  });
}

// ── The gate ──────────────────────────────────────────────────────────────

const ARCH_HEIGHT = 58;
const ARCH_LEFT = -0.45;
const ARCH_RIGHT = 2.2;

export function archBounds(map: MidwayMap): Box {
  const y = map.height - 1;
  const left = toScreen(map.avenueX + ARCH_LEFT - 0.6, y + 0.3);
  const right = toScreen(map.avenueX + ARCH_RIGHT + 0.8, y - 0.3);
  return { left: left.x, right: right.x, top: right.y - ARCH_HEIGHT - 26, bottom: left.y };
}

/** The gate into the street: two steel pillars with neon strips, and the sign between them. */
export function drawArch(ctx: Ctx, map: MidwayMap, t: number) {
  const y = map.height - 0.75;
  const left = map.avenueX + ARCH_LEFT;
  const right = map.avenueX + ARCH_RIGHT;
  for (const px of [left, right]) {
    box(
      ctx,
      px,
      y - 0.15,
      0.26,
      0.26,
      0,
      ARCH_HEIGHT,
      palette.metal,
      palette.metalShade,
      palette.metalDark,
    );
    const strip = faceQuad(
      { x: px + 0.1, y: y + 0.11 },
      { x: px + 0.16, y: y + 0.11 },
      0,
      1,
      6,
      ARCH_HEIGHT - 4,
    );
    poly(ctx, strip, palette.neonPink);
    lit(ctx, () => trace(ctx, strip));
  }
  const centre = at((left + right + 0.26) / 2, y, ARCH_HEIGHT + 2);
  onPlane(ctx, centre, () => {
    ctx.save();
    ctx.translate(0, -19);
    neonSign(ctx, 'TESSL CARNIVAL', 56, 9, palette.neonGold, palette.neonPink);
    ctx.restore();
    neonSign(ctx, 'CHIBA CITY', 92, 20, palette.neonPink, palette.neonBlue);
    for (let i = 0; i < 14; i++)
      bulb(ctx, -44 + i * (88 / 13), 13.5, 1.3, Math.sin(t * 5 - i * 0.8) > 0);
  });
  for (const px of [left, right]) {
    const top = at(px + 0.13, y - 0.02, ARCH_HEIGHT + 2);
    neonDot(ctx, top[0], top[1], 1.8, palette.neonRed, Math.sin(t * 2 + px) > -0.3);
  }
}

// ── The sky ───────────────────────────────────────────────────────────────

export interface Smog {
  x: number;
  y: number;
  size: number;
  speed: number;
}

/** A long, low bank of smog drifting over the city. */
export function drawSmog(ctx: Ctx, x: number, y: number, size: number) {
  ctx.globalAlpha = 0.7;
  ctx.fillStyle = palette.smog;
  ctx.beginPath();
  ctx.roundRect(x - 40 * size, y - 6 * size, 80 * size, 8 * size, 4 * size);
  ctx.roundRect(x - 22 * size, y - 11 * size, 46 * size, 8 * size, 4 * size);
  ctx.fill();
  ctx.fillStyle = palette.smogShade;
  ctx.beginPath();
  ctx.roundRect(x - 40 * size, y + 1 * size, 80 * size, 3 * size, 1.5 * size);
  ctx.fill();
  ctx.globalAlpha = 1;
}

export interface Floater {
  x: number;
  y: number;
  age: number;
  color: string;
}

/** Little drones lifting off the street into the smog, their lights blinking. */
export function drawFloaters(ctx: Ctx, floaters: readonly Floater[]) {
  for (const f of floaters) {
    ctx.globalAlpha = Math.max(0, Math.min(1, 6 - f.age));
    const sway = Math.sin(f.age * 2) * 3;
    const x = f.x + sway;
    stroke(
      ctx,
      [
        [x - 7, f.y - 2],
        [x + 7, f.y - 2],
      ],
      palette.metalShade,
      1,
    );
    oval(ctx, x - 7, f.y - 2.5, 3, 0.8, palette.metal);
    oval(ctx, x + 7, f.y - 2.5, 3, 0.8, palette.metal);
    oval(ctx, x, f.y, 4, 2.2, palette.metalDark);
    neonDot(ctx, x, f.y + 1.5, 1, f.color, Math.sin(f.age * 8) > -0.4);
  }
  ctx.globalAlpha = 1;
}

/** How many raindrops fall across the view at once. */
const RAINDROPS = 140;

/** Rain slanting down across the view. Cheap: one path of short lines. */
export function drawRain(ctx: Ctx, view: Box, t: number) {
  const w = view.right - view.left;
  const h = view.bottom - view.top + 20;
  ctx.strokeStyle = palette.rain;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (let i = 0; i < RAINDROPS; i++) {
    const fall = (hash(i, 0, 3) + t * (0.7 + hash(i, 1, 3) * 0.4)) % 1;
    const x = view.left + (((((hash(i, 2, 3) - fall * 0.1) * w) % w) + w) % w);
    const y = view.top - 10 + fall * h;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 1.5, y + 8);
  }
  ctx.stroke();
}

// ── Everything else ───────────────────────────────────────────────────────

export function drawProp(ctx: Ctx, prop: Prop, t: number) {
  switch (prop.kind) {
    case 'bar':
      return bar(ctx, prop, t);
    case 'tower':
      return tower(ctx, prop, t);
    case 'clinic':
      return clinic(ctx, prop, t);
    case 'ad-tower':
      return adTower(ctx, prop, t);
    case 'arcade':
      return arcade(ctx, prop, t);
    case 'stall':
      return stall(ctx, prop, t);
    case 'noodle-cart':
      return noodleCart(ctx, prop, t);
    case 'checkpoint':
      return checkpoint(ctx, prop, t);
    case 'crates':
      return crates(ctx, prop);
    case 'vending-machine':
      return vendingMachine(ctx, prop, t);
    case 'lamp':
      return lamp(ctx, prop);
    case 'cable-pole':
      return cablePole(ctx, prop);
    case 'billboard':
      return billboard(ctx, prop, t);
  }
}

export function drawBooth(ctx: Ctx, slot: BoothSlot, name: string, t: number, glow: boolean) {
  booth(ctx, slot, name, t, glow);
}

/** A rounded callout with a line of text, pointing down at a screen point. */
export function label(ctx: Ctx, text: string, x: number, y: number) {
  const { colors, radius } = theme;
  ctx.font = canvasFont('small', 'bold');
  const width = ctx.measureText(text).width + 22;
  const height = theme.font.small + 14;
  ctx.fillStyle = colors.background;
  ctx.strokeStyle = colors.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x - width / 2, y - height / 2, width, height, Math.min(radius, height / 2));
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 6, y + height / 2);
  ctx.lineTo(x + 6, y + height / 2);
  ctx.lineTo(x, y + height / 2 + 7);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = colors.accent;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 1);
}
