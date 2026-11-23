// Both partners on one stage: work asked of Codex and Gemini side by side.
// Claude stands at the left, where the request starts; Codex and Gem stand
// together at the right, each under a pill that says what it is doing or
// how it came out, the request flowing along the floor to each one still at
// work. When both approve, all three hop. The card's scene is TRIO_HEIGHT
// tall; the band's strip, TRIO_ROW_HEIGHT, shows the three of them small at
// its left and each partner's state in a line.
import { GEMINI, clawd, codexAvatar, codexSprite, confetti, escape, fit, type ClawdMood, type Sprite } from './art'
import { D, MONO, SANS, arrive, clockCorner, facts, fitKicker, ground, idOf, kicker, kickerWidth } from './duet'
import { geminiAvatar } from './gemini-art'

export const TRIO_HEIGHT = 200
export const TRIO_ROW_HEIGHT = 62

export type TrioSide = {
  model: string
  state: 'queued' | 'working' | 'done' | 'failed' | 'stopped'
  /** At work: what it does now (a step, a file). */
  doing?: string
  /** Done: its verdict or the task's state, in its colour. */
  stamp?: string
  stampColour?: string
  sprite?: Sprite
}

export type TrioStage = {
  tag: string
  /** Who works on it, for the kicker: "Codex and Gemini", or "Claude, Codex and Gemini" when Claude looks too. */
  who?: string
  title: string
  headline: string
  ref?: string
  claudeMood?: ClawdMood
  codex: TrioSide
  gemini: TrioSide
  time: string
  clock?: number
  facts?: (string | [string, string])[]
  /** The band's buttons sit over the right end. */
  controls?: number
  /** Both approved: a cheer. */
  party?: boolean
}

const n1 = (v: number) => v.toFixed(1)
const room = (px: number, size: number) => Math.max(4, Math.floor(px / (size * 0.52)))
const PARTNER = { codex: D.codex, gemini: GEMINI }
const working = (s: TrioSide) => s.state === 'working' || s.state === 'queued'

/** A side's pill over its head: what it is doing (with dots while it works), or how it came out. */
function pill(cx: number, y: number, s: TrioSide, partner: 'codex' | 'gemini', maxW: number) {
  const colour = s.state === 'failed' ? D.bad : s.state === 'done' ? (s.stampColour ?? PARTNER[partner]) : PARTNER[partner]
  const words = s.state === 'done' ? (s.stamp ?? 'Answered') : s.state === 'failed' ? 'Failed' : s.state === 'stopped' ? 'Stopped' : s.state === 'queued' ? 'Queued' : (s.doing ?? 'Working')
  const done = s.state === 'done' || s.state === 'failed' || s.state === 'stopped'
  const size = done ? 10 : 10.5
  const text = fit(done ? words.toUpperCase() : words, room(maxW - (done ? 16 : 30), size))
  const w = Math.min(maxW, text.length * size * (done ? 0.68 : 0.56) + (done ? 18 : 30))
  const dots = done
    ? ''
    : [0, 1, 2]
        .map(i => `<circle cx="${n1(cx - w / 2 + 9 + i * 5)}" cy="${y}" r="1.7" fill="${colour}"><animate attributeName="opacity" values=".25;1;.25" dur="1.1s" begin="${(i * 0.18).toFixed(2)}s" repeatCount="indefinite"/></circle>`)
        .join('')
  const tx = done ? cx : cx - w / 2 + 25
  return (
    `<rect x="${n1(cx - w / 2)}" y="${y - 10}" width="${n1(w)}" height="20" rx="10" fill="${colour}" fill-opacity="${done ? 0.16 : 0.1}" stroke="${colour}" stroke-opacity="${done ? 0.9 : 0.5}" stroke-width="${done ? 1.4 : 1}"/>` +
    dots +
    `<text x="${n1(tx)}" y="${y + 3.6}" text-anchor="${done ? 'middle' : 'start'}" font-size="${size}" font-weight="${done ? 850 : 600}" letter-spacing="${done ? 0.8 : 0}" fill="${done ? colour : '#fff'}" fill-opacity="${done ? 1 : 0.9}" font-family="${done ? SANS : MONO}">${escape(text)}</text>`
  )
}

/** The figure for a side: its companion when its art is at hand, else its mark. */
function figure(partner: 'codex' | 'gemini', s: TrioSide, cx: number, floor: number, size: number) {
  if (s.sprite) return codexSprite(s.sprite, cx, floor - size * 0.46, size)
  return partner === 'codex' ? codexAvatar(cx, floor - 15, 13) : geminiAvatar(cx, floor - 15, 13)
}

const hop = (begin: number) =>
  `<animateTransform attributeName="transform" type="translate" values="0 0;0 -13;0 0" keyTimes="0;.45;1" begin="${begin}s" dur="0.5s" repeatCount="2" fill="freeze" calcMode="spline" keySplines=".2 .7 .4 1;.5 0 .8 .4"/>`
const bob = `<animateTransform attributeName="transform" type="translate" values="0 0;0 -2.5;0 0" dur="1.3s" repeatCount="indefinite" calcMode="spline" keyTimes="0;.5;1" keySplines=".4 0 .6 1;.4 0 .6 1"/>`

/** The card's scene: the kicker and the clock, the headline and facts, and the three of them on the floor. */
export function trioSvg(t: TrioStage, width_: number) {
  const W = Math.round(Math.max(480, width_))
  const H = TRIO_HEIGHT
  const controls = t.controls ?? 0
  const DW = W - controls
  const live = working(t.codex) || working(t.gemini)
  const colour = t.party ? D.good : live ? D.violet : D.dim
  const id = idOf('trio', W, t.title, t.codex.state, t.gemini.state, t.codex.stamp, t.gemini.stamp)
  const g = ground(id, W, H, colour, { controls, from: 'right' })
  const x = 24
  const right = DW - 22
  const textW = right - x
  const k = fitKicker(`${t.tag} · ${t.who ?? 'Codex and Gemini'}`, textW - 120)
  const kw = kickerWidth(k) + 10
  const line1 =
    kicker(x, 30, k, colour) +
    (textW - kw - 120 > 50 ? `<text x="${n1(x + kw)}" y="30" font-size="12" font-weight="560" fill="#fff" fill-opacity=".55">${escape(fit(t.title, room(textW - kw - 120, 12)))}</text>` : '') +
    clockCorner(right, 30, { clock: t.clock, time: t.time, live, id })
  const line2 = arrive(`<text x="${x}" y="61" font-size="19" font-weight="720" letter-spacing="-.25" fill="${D.ink}">${escape(fit(t.headline, room(textW, 19)))}</text>`)
  const line3 = t.facts?.length ? facts(x, 85, textW, t.facts) : ''

  const floor = H - 14
  const x0 = 14
  const x1 = DW - 14
  const lx = x0 + 34
  const gx = x1 - 40
  const cx = gx - 104
  const size = 54
  // Lights on whoever still works; a cheer lights all three.
  const spot = (sx: number, tint: string) =>
    `<path d="M${n1(sx - 10)} 100L${n1(sx + 10)} 100L${n1(sx + 46)} ${floor}L${n1(sx - 46)} ${floor}Z" fill="${tint}" fill-opacity=".09"${live ? '><animate attributeName="fill-opacity" values=".05;.12;.05" dur="3s" repeatCount="indefinite"/></path>' : '/>'}<ellipse cx="${n1(sx)}" cy="${floor}" rx="44" ry="6" fill="${tint}" fill-opacity=".22"/>`
  let bench = ''
  if (t.party) bench += spot(lx, D.good) + spot(cx, D.good) + spot(gx, D.good)
  else {
    if (working(t.codex)) bench += spot(cx, D.codex)
    if (working(t.gemini)) bench += spot(gx, GEMINI)
  }
  bench += `<defs><linearGradient id="${id}-floor" x1="${lx}" x2="${gx}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${D.claude}" stop-opacity=".55"/><stop offset=".55" stop-color="${D.codex}" stop-opacity=".45"/><stop offset="1" stop-color="${GEMINI}" stop-opacity=".55"/></linearGradient></defs>`
  bench += `<path d="M${x0} ${floor}H${x1}" stroke="url(#${id}-floor)" stroke-width="1.5"/>`
  // The request on its way to each partner still at work: a dot along the floor in its colour.
  const lane = (to: number, y: number, tint: string, begin: number) =>
    `<path d="M${lx + 30} ${y}H${to}" stroke="${tint}" stroke-opacity=".28" stroke-dasharray="2 5"/><circle cy="${y}" r="2.4" fill="${tint}"><animate attributeName="cx" from="${lx + 30}" to="${to}" dur="2.6s" begin="${begin}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.15;.85;1" dur="2.6s" begin="${begin}s" repeatCount="indefinite"/></circle>`
  if (working(t.codex)) bench += lane(cx - 30, floor - 9, D.codex, 0)
  if (working(t.gemini)) bench += lane(gx - 30, floor - 21, GEMINI, 0.9)
  bench += [lx, cx, gx].map((fx, i) => `<ellipse cx="${fx}" cy="${floor + 1}" rx="${i ? 20 : 24}" ry="3" fill="#000" opacity=".5"/>`).join('')
  const mood: ClawdMood = t.claudeMood ?? (t.party ? 'happy' : live ? 'watch' : 'read')
  bench += `<g>${t.party ? hop(0.5) : ''}${clawd(lx, floor - 16.5, 3.1, mood)}</g>`
  bench += `<g opacity="${working(t.codex) || t.codex.state === 'done' ? 1 : 0.7}"><g>${t.party ? hop(0.65) : working(t.codex) ? bob : ''}${figure('codex', t.codex, cx, floor, size)}</g></g>`
  bench += `<g opacity="${working(t.gemini) || t.gemini.state === 'done' ? 1 : 0.7}"><g>${t.party ? hop(0.8) : working(t.gemini) ? bob : ''}${figure('gemini', t.gemini, gx, floor, size - 6)}</g></g>`
  // Names and models under nobody's feet: over their heads, each its pill.
  const py = floor - 74
  bench += pill(cx, py, t.codex, 'codex', 100) + pill(gx, py, t.gemini, 'gemini', 100)
  bench += `<text x="${cx}" y="${py - 17}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${D.codex}" fill-opacity=".85">${escape(fit(`Codex · ${t.codex.model}`, 22))}</text>`
  bench += `<text x="${gx}" y="${py - 17}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${GEMINI}" fill-opacity=".85">${escape(fit(/gemini/i.test(t.gemini.model) ? t.gemini.model : `Gemini · ${t.gemini.model}`, 22))}</text>`
  if (t.party) bench += confetti((lx + gx) / 2, floor - 40, 0.4, [D.good, D.claude, D.codex, GEMINI, D.ink])

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${SANS}">
<defs>${g.defs}</defs>
${g.body}
<g clip-path="url(#${id}-card)">${t.party ? `<rect width="${DW}" height="3" fill="${D.good}" opacity=".9"/>` : ''}${bench}</g>
${line1}
${line2}
${line3}
</svg>`
}

/** The band's strip: the three of them small at the left, the kicker and title, and each partner's state. */
export function trioRowSvg(t: TrioStage, width_: number) {
  const W = Math.round(Math.max(t.controls === 0 ? 300 : 480, width_))
  const H = TRIO_ROW_HEIGHT
  const controls = t.controls ?? 0
  const DW = W - controls
  const live = working(t.codex) || working(t.gemini)
  const colour = t.party ? D.good : live ? D.violet : D.dim
  const id = idOf('trio-row', W, t.title, t.codex.state, t.gemini.state)
  const g = ground(id, W, H, colour, { controls, rx: 14 })
  const floor = H - 10
  const figs =
    `<path d="M10 ${floor}H120" stroke="${colour}" stroke-opacity=".45"/>` +
    clawd(26, floor - 11, 2.2, t.claudeMood ?? (live ? 'watch' : 'read')) +
    `<g>${working(t.codex) ? bob : ''}${t.codex.sprite ? codexSprite(t.codex.sprite, 66, floor - 15, 32) : codexAvatar(66, floor - 12, 10)}</g>` +
    `<g>${working(t.gemini) ? bob : ''}${t.gemini.sprite ? codexSprite(t.gemini.sprite, 102, floor - 14, 30) : geminiAvatar(102, floor - 12, 10)}</g>`
  const x = 132
  const right = DW - 16
  const textW = right - x
  const k = fitKicker(`${t.tag} · ${t.who === 'Claude, Codex and Gemini' ? 'all three' : 'both'}`, textW - 110)
  const kw = kickerWidth(k) + 10
  const line1 = kicker(x, 24, k, colour) + `<text x="${n1(x + kw)}" y="24" font-size="12" font-weight="560" fill="#fff" fill-opacity=".55">${escape(fit(t.title, room(textW - kw - 110, 12)))}</text>` + clockCorner(right, 24, { clock: t.clock, time: t.time, live, id })
  const say = (s: TrioSide) => (s.state === 'done' ? (s.stamp ?? 'answered') : s.state === 'failed' ? 'failed' : s.state === 'stopped' ? 'stopped' : s.state === 'queued' ? 'queued' : (s.doing ?? 'working'))
  const half = Math.floor(textW / 2) - 8
  const part = (name: string, s: TrioSide, tint: string, at: number) =>
    `<text x="${at}" y="47" font-size="13" font-weight="700" fill="${tint}">${name}<tspan font-weight="560" fill="${s.state === 'done' ? (s.stampColour ?? tint) : s.state === 'failed' ? D.bad : '#fff'}" fill-opacity="${s.state === 'done' ? 1 : 0.85}"> ${escape(fit(say(s), room(half - name.length * 8, 13)))}</tspan></text>`
  const line2 = arrive(part('Codex', t.codex, D.codex, x) + part('Gemini', t.gemini, GEMINI, x + half + 12))
  const pulse = live ? `<rect x="0" y="${H - 2}" width="80" height="2" fill="${colour}" opacity=".8"><animate attributeName="x" from="-80" to="${DW}" dur="2.4s" repeatCount="indefinite"/></rect>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${SANS}">
<defs>${g.defs}</defs>
${g.body}
<g clip-path="url(#${id}-card)">${figs}${pulse}</g>
${line1}
${line2}
</svg>`
}
