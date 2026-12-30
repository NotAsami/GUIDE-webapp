/**
 * The title screen's scene, as pure functions (ported from direction 7 of
 * `.impeccable/mocks/directions.html`). Every field takes (u, v) in 0..1 over
 * its own surface plus the time in seconds, and returns a luminance in 0..1;
 * `ditherInto` maps luminance onto a palette through an 8×8 Bayer threshold,
 * `asciiRows` onto glyphs. `TitleScene.tsx` owns the canvases and the loop.
 *
 * The picture is one continuous scene cut into three surfaces: the sky above
 * the letterbox band, the band itself, and the lake below. `r` is a surface's
 * height over the band's, so the sky and lake can carry the band's light on
 * without a seam.
 */

export type Rgb = readonly [number, number, number]

export const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21]

export const RAMP = ' .:-=+*#%@'

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

/** `#rrggbb` → rgb. Anything else (an unset token) reads as black. */
export function hexRgb(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return [0, 0, 0]
  const n = parseInt(m[1], 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

const scale = (c: Rgb, k: number): Rgb => [Math.round(c[0] * k), Math.round(c[1] * k), Math.round(c[2] * k)]

/** Dark to light: near-black, two violet shadows, cyan in the middle, beige where the light lands. */
export function warmPalette(t: { violet: string; cyanDim: string; cyan: string; beige: string }): Rgb[] {
  const violet = hexRgb(t.violet)
  return [[6, 6, 12], scale(violet, 0.2), scale(violet, 0.45), hexRgb(t.cyanDim), hexRgb(t.cyan), hexRgb(t.beige)]
}

/** Fill an RGBA buffer of w×h from a luminance field. `aspect` is the surface's
 *  on-screen width over height, not the buffer's, so shapes stay round. */
export function ditherInto(
  data: Uint8ClampedArray, w: number, h: number, pal: readonly Rgb[],
  field: (u: number, v: number, aspect: number) => number, aspect: number,
) {
  const top = pal.length - 1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const th = (BAYER[(y & 7) * 8 + (x & 7)] + 0.5) / 64
    const c = pal[Math.max(0, Math.min(top, Math.floor(field(x / w, y / h, aspect) * top + th)))]
    const i = (y * w + x) * 4
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255
  }
}

/** Rows of glyphs from a field. A field may return a glyph instead of a luminance. */
export function asciiRows(cols: number, rows: number, field: (u: number, v: number, c: number, r: number) => number | string, ramp = RAMP): string {
  let out = ''
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = field(c / cols, r / rows, c, r)
      out += typeof v === 'string' ? v : ramp[Math.max(0, Math.min(ramp.length - 1, (v * (ramp.length - 1)) | 0))]
    }
    if (r < rows - 1) out += '\n'
  }
  return out
}

export const wave = (u: number, v: number, t: number) =>
  (Math.sin(u * 18 + v * 14 + t * 0.7) + Math.sin(u * 6 - v * 26 - t * 0.45) + Math.sin((u + v) * 10 + t * 0.3) + 3) / 6

/** Where the land starts at u: a ridge line with spires standing out of it. */
function skyline(u: number, t: number) {
  const ridge = 0.6 + 0.05 * Math.sin(u * 17 + t * 0.02) + 0.03 * Math.sin(u * 41)
  const spire = (Math.floor(u * 38) % 5 === 0 || Math.floor(u * 61) % 7 === 0) ? 0.07 + 0.08 * Math.abs(Math.sin(u * 90)) : 0
  return ridge - spire
}

/** The band's landscape: a glow around (sunU, sunV), the land, fog at the foot.
 *  v may run past 0..1, which is how the sky and lake continue it. */
export function landscape(u: number, v: number, t: number, sunU: number, sunV: number, a: number) {
  const du = (u - sunU) * a
  let l = 0.08 + 0.55 * Math.max(0, 1 - Math.hypot(du, (v - sunV) * 1.3) * 2.2 / Math.max(1, a * 0.6))
  if (v > skyline(u, t)) l = 0.04 + 0.05 * Math.sin(u * 300) ** 2
  if (v > 0.74) l += 0.22 * Math.max(0, 1 - Math.abs(v - 0.8) * 9) * (0.6 + 0.4 * Math.sin(u * 13 + v * 30 + t * 0.4))
  return clamp01(l * (1 - 0.5 * Math.hypot(u - 0.5, v - 0.5)))
}

/** A star field in square units (u·a, v), so surfaces of different shapes agree. */
export function stars(u: number, v: number, t: number, a: number) {
  const cx = Math.floor(u * a * 160), cy = Math.floor(v * 160)
  const h = Math.abs(Math.sin(cx * 127.1 + cy * 311.7) * 43758.5453) % 1
  if (h > 0.006) return 0
  return 0.55 + 0.45 * Math.sin(t * (0.6 + h * 300) + h * 9000) ** 2   // each twinkles at its own pace
}

// The visible half of a d20, face-on: ten triangles. H = the outline's six
// corners, T = the top face's three corners.
type Pt = readonly [number, number]
const P = (deg: number, rad: number): Pt => [Math.cos(deg * Math.PI / 180) * rad, Math.sin(deg * Math.PI / 180) * rad]
const H = [0, 1, 2, 3, 4, 5].map(i => P(-90 + 60 * i, 0.36))
const T = [P(-90, 0.2), P(30, 0.2), P(150, 0.2)]
const FACES: readonly (readonly [Pt, Pt, Pt])[] = [
  [T[0], T[1], T[2]], [T[0], T[1], H[1]], [T[1], T[2], H[3]], [T[2], T[0], H[5]],
  [T[0], H[5], H[0]], [T[0], H[0], H[1]], [T[1], H[1], H[2]], [T[1], H[2], H[3]], [T[2], H[3], H[4]], [T[2], H[4], H[5]],
]
/** The die's outline is a hexagon of corner radius .36; this is its inner radius. */
const DIE_INNER = 0.36 * Math.cos(Math.PI / 6)

export function inDie(x: number, y: number) {
  return [0, 60, 120].every(d => Math.abs(x * Math.cos(d * Math.PI / 180) + y * Math.sin(d * Math.PI / 180)) <= DIE_INNER)
}

/** The die at (x, y) from its centre, lit by a light circling slowly. Call inside `inDie` only. */
export function die(x: number, y: number, t: number) {
  const light = t * 0.35
  const side = (p: Pt, q: Pt) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])
  const segDist = (p: Pt, q: Pt) => {
    const dx = q[0] - p[0], dy = q[1] - p[1]
    const k = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy)))
    return Math.hypot(x - p[0] - k * dx, y - p[1] - k * dy)
  }
  for (let i = 0; i < FACES.length; i++) {
    const [A, B, C] = FACES[i], s1 = side(A, B), s2 = side(B, C), s3 = side(C, A)
    if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) {
      if (Math.min(segDist(A, B), segDist(B, C), segDist(C, A)) < 0.005) return 0.9   // the edges catch the light
      const cx = (A[0] + B[0] + C[0]) / 3, cy = (A[1] + B[1] + C[1]) / 3
      return i === 0 ? 0.62 + 0.25 * Math.cos(light)
        : 0.14 + 0.55 * Math.max(0, Math.cos(Math.atan2(cy, cx) - light)) * (i < 4 ? 1 : 0.8)
    }
  }
  return 0.9
}

/** Where the die hangs in the band, and how big: its size in band heights. */
export type Composition = { sunU: number; sunV: number; size: number }
export const composition = (bandAspect: number): Composition =>
  bandAspect < 1.6 ? { sunU: 0.5, sunV: 0.36, size: 0.62 } : { sunU: 0.3, sunV: 0.38, size: 0.6 }

/** The band: the landscape, with the die where its sun would be, rising behind the land. */
export function band(u: number, v: number, t: number, a: number, k: Composition) {
  const x = (u - k.sunU) * a / k.size, y = (v - k.sunV) / k.size
  if (inDie(x, y) && v < skyline(u, t)) return die(x, y, t)
  const l = landscape(u, v, t, k.sunU, k.sunV, a) * (Math.hypot(x, y) < 0.4 ? 0.7 : 1)
  return v < 0.55 ? Math.max(l, stars(u, v + 9, t, a) * (1 - v / 0.55)) : l   // stars thin out towards the horizon
}

/** The sky above the band: the band's own sky carried on up, with stars. r = sky height / band height. */
export function sky(u: number, v: number, t: number, a: number, r: number, k: Composition) {
  return Math.max(landscape(u, (v - 1) * r, t, k.sunU, k.sunV, a * r), stars(u, v * r, t, a * r))
}

/** The lake below the band: the die's glow as a rippled column. r = lake height / band height. */
export function lake(u: number, v: number, t: number, a: number, r: number, k: Composition) {
  const y = v * r, x = (u - k.sunU) * a * r
  const ripple = 0.55 + 0.45 * Math.sin(y * 120 - t * 1.8 + Math.sin(u * 37 + t * 0.3) * 2.5)
  const glow = 0.55 * Math.max(0, 1 - Math.hypot(x * 2.2, (y - 0.12) * 1.6) * 1.4) * ripple
  const fade = Math.min(1, y * 8)                     // starts as dark as the band's foot, so no seam
  return clamp01((0.05 + (glow + 0.05 * wave(u, y * 4, t)) * fade) * (1 - 0.7 * v))
}

/** ASCII glints on the lake, under the die. */
export function glints(u: number, v: number, t: number, k: Composition) {
  const x = u - k.sunU + 0.018 * Math.sin(v * 34 + t * 1.4)
  const column = Math.max(0, 1 - Math.abs(x) * 13) * (1 - v) * (0.4 + 0.6 * Math.sin(v * 70 - t * 2.6 + u * 25) ** 2)
  return Math.min(1, column * 0.9 + 0.12 * wave(u, v * 3, t) * (1 - v))
}

/** The film perforation along the top edge, running. */
export const perforation = (c: number, t: number) => '▮▯·'[(c + Math.floor(t * 6)) % 3]
