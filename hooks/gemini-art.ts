// Gemini's companion on the stage, drawn here (Codex's is cut from the Codex
// app's own art; Antigravity ships none to borrow): Gem, a small blue gem
// with a face, and two tiny twins circling it. Each mood is a strip of frames
// the stage plays like Codex's sprites: idle, wave, work, think, happy, dizzy
// and jump.
import type { Sprite } from './art'

const W = 64
const H = 64
const LIGHT = '#8EC4FF'
const MID = '#4C9DFF'
const DEEP = '#2C6FE0'
const INK = '#0E1B33'

type Face = {
  /** Where the eyes look (-1..1 each way), or a mood of their own. */
  look?: { x: number; y: number }
  eyes?: 'open' | 'blink' | 'happy' | 'spin'
  mouth?: 'smile' | 'open' | 'flat' | 'o'
  /** The body's lift (px, up is negative), its tilt (deg) and squash (1 = none). */
  lift?: number
  tilt?: number
  squash?: number
  /** The twins' angle around the gem (deg), and how far out. */
  orbit?: number
  spread?: number
  /** An arm up (wave), and dots of thought. */
  arm?: number
  dots?: number
  /** A spark at work. */
  spark?: number
}

const n = (v: number) => v.toFixed(1)

function frame(f: Face, i: number, x0 = i * W) {
  const lift = f.lift ?? 0
  const tilt = f.tilt ?? 0
  const sq = f.squash ?? 1
  const cx = W / 2
  const cy = 36 + lift
  const look = f.look ?? { x: 0, y: 0 }
  // The gem: a rounded six-sided stone, lit from the top left.
  const body =
    `<path d="M${cx} ${cy - 21}L${cx + 17} ${cy - 9}L${cx + 15} ${cy + 12}Q${cx} ${cy + 22} ${cx - 15} ${cy + 12}L${cx - 17} ${cy - 9}Z" fill="url(#g${i})" stroke="${DEEP}" stroke-width="1.6" stroke-linejoin="round"/>` +
    `<path d="M${cx} ${cy - 21}L${cx - 17} ${cy - 9}L${cx - 6} ${cy - 6}Z" fill="#fff" fill-opacity=".35"/>` +
    `<path d="M${cx} ${cy - 21}L${cx + 17} ${cy - 9}L${cx + 6} ${cy - 6}Z" fill="#fff" fill-opacity=".12"/>`
  const ex = 6.2
  const ey = cy + 1
  let eyes = ''
  if (f.eyes === 'blink') eyes = `<path d="M${cx - ex - 3} ${ey}h6M${cx + ex - 3} ${ey}h6" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>`
  else if (f.eyes === 'happy')
    eyes = `<path d="M${cx - ex - 3} ${ey + 1}q3 -4 6 0M${cx + ex - 3} ${ey + 1}q3 -4 6 0" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>`
  else if (f.eyes === 'spin') {
    const a = ((i * 90) / 180) * Math.PI
    eyes = [cx - ex, cx + ex]
      .map(x => `<circle cx="${x}" cy="${ey}" r="3.6" fill="#fff"/><circle cx="${n(x + Math.cos(a) * 1.6)}" cy="${n(ey + Math.sin(a) * 1.6)}" r="1.5" fill="${INK}"/>`)
      .join('')
  } else {
    eyes = [cx - ex, cx + ex].map(x => `<ellipse cx="${x}" cy="${ey}" rx="3.4" ry="4" fill="#fff"/><circle cx="${n(x + look.x * 1.5)}" cy="${n(ey + look.y * 1.7)}" r="1.9" fill="${INK}"/>`).join('')
  }
  const my = cy + 9
  const mouth =
    f.mouth === 'open'
      ? `<path d="M${cx - 3.5} ${my - 1}q3.5 5 7 0z" fill="${INK}"/>`
      : f.mouth === 'flat'
        ? `<path d="M${cx - 2.5} ${my}h5" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>`
        : f.mouth === 'o'
          ? `<circle cx="${cx}" cy="${my}" r="1.8" fill="${INK}"/>`
          : `<path d="M${cx - 3} ${my - 1}q3 3 6 0" fill="none" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>`
  // An arm: a little stub that rises to wave.
  const arm =
    f.arm !== undefined
      ? `<path d="M${cx + 15} ${cy + 2}q${n(6 + f.arm * 2)} ${n(-4 - f.arm * 6)} ${n(4 + f.arm * 3)} ${n(-10 - f.arm * 6)}" fill="none" stroke="${MID}" stroke-width="4.5" stroke-linecap="round"/>`
      : ''
  // The twins: two small stars of light circling the gem.
  const r = (f.spread ?? 1) * 24
  const t = ((f.orbit ?? 0) * Math.PI) / 180
  const twin = (a: number, s: number) => {
    const x = cx + Math.cos(a) * r
    const y = cy - 4 + Math.sin(a) * r * 0.45
    return `<circle cx="${n(x)}" cy="${n(y)}" r="${s}" fill="${LIGHT}"/><circle cx="${n(x)}" cy="${n(y)}" r="${n(s * 0.45)}" fill="#fff"/>`
  }
  const twins = twin(t, 2.6) + twin(t + Math.PI, 2.2)
  const dots = Array.from({ length: f.dots ?? 0 }, (_, k) => `<circle cx="${cx + 13 + k * 5}" cy="${cy - 24 - k * 2}" r="${1.6 + k * 0.4}" fill="${LIGHT}"/>`).join('')
  const spark = f.spark !== undefined ? `<path d="M${cx - 20} ${cy + 16}l${n(2 + f.spark)} ${n(-3 - f.spark)}M${cx - 22} ${cy + 12}l${n(3 + f.spark)} 0" stroke="#FFD86B" stroke-width="1.6" stroke-linecap="round"/>` : ''
  const shadow = `<ellipse cx="${cx}" cy="58" rx="${n(13 - Math.min(6, Math.abs(lift) * 0.3))}" ry="2.6" fill="#000" fill-opacity=".25"/>`
  const pose = `transform="translate(${x0} 0)"`
  const inner = `<g transform="rotate(${tilt} ${cx} ${cy}) translate(${cx} ${cy}) scale(${n(1 / sq)} ${sq}) translate(${-cx} ${-cy})">${arm}${body}${eyes}${mouth}</g>`
  return `<g ${pose}><defs><linearGradient id="g${i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${LIGHT}"/><stop offset=".55" stop-color="${MID}"/><stop offset="1" stop-color="${DEEP}"/></linearGradient></defs>${shadow}${twins}${inner}${dots}${spark}</g>`
}

function strip(frames: Face[], fps: number): Sprite {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * frames.length}" height="${H}" viewBox="0 0 ${W * frames.length} ${H}">${frames.map((f, i) => frame(f, i)).join('')}</svg>`
  return { href: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`, frames: frames.length, fps, w: W, h: H }
}

let made: Record<string, Sprite> | undefined

/** Gem's moods, made once: the same names as Codex's sprite rows. */
export function geminiMascot(): Record<string, Sprite> {
  if (made) return made
  const bob = [0, -1, -2, -2, -1, 0]
  made = {
    idle: strip(
      bob.map((lift, i) => ({ lift, orbit: i * 60, eyes: i === 4 ? 'blink' : 'open', mouth: 'smile' })),
      6,
    ),
    wave: strip([0, 1, 0.4, 1].map((arm, i) => ({ arm, orbit: i * 90, mouth: 'open', look: { x: 0.4, y: 0 } })), 6),
    work: strip(
      [0, -1, 0, -1, 0, -1].map((lift, i) => ({ lift, orbit: i * 60, look: { x: 0, y: 1 }, mouth: 'flat', spark: i % 3 })),
      7,
    ),
    think: strip(
      [1, 2, 3, 3, 2, 1].map((dots, i) => ({ dots, orbit: i * 30, look: { x: -0.7, y: -0.8 }, mouth: 'o', spread: 0.9 })),
      5,
    ),
    happy: strip(
      [0, -4, -7, -4, 0, -2].map((lift, i) => ({ lift, orbit: i * 60, eyes: 'happy', mouth: 'open', spread: 1.1 })),
      7,
    ),
    dizzy: strip(
      [-8, -4, 0, 4, 8, 4, 0, -4].map((tilt, i) => ({ tilt, orbit: i * 45, eyes: 'spin', mouth: 'flat', spread: 1.2 })),
      6,
    ),
    jump: strip(
      [
        { lift: 0, squash: 0.85 },
        { lift: -8, squash: 1.08 },
        { lift: -14, squash: 1.04 },
        { lift: -8, squash: 1 },
        { lift: 0, squash: 0.9 },
      ].map((f, i) => ({ ...f, orbit: i * 72, eyes: 'happy', mouth: 'open' })),
      8,
    ),
  }
  return made
}

/** Gem as a still mark, for where Codex's hexagon mark would go. */
export function geminiAvatar(cx: number, cy: number, r: number) {
  const s = r / 15
  return `<g transform="translate(${n(cx - 32 * s * 1.2)} ${n(cy - 36 * s * 1.2)}) scale(${n(s * 1.2)})">${frame({ mouth: 'smile', orbit: 30 }, 99, 0)}</g>`
}
