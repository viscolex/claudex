// Asks Antigravity's agent (Claudex's own, started headless for the question,
// else a running app's) whether it is signed in, which Gemini models it offers
// and how much of the plan's quota is left. No model runs. Prints one JSON line:
//
//   { ok: true, running: true, own, version, signedIn, plan, models: [...], usage: { groups: [...] } }
//   { ok: true, running: false, installed, signIn }  no agent: not installed, or signed out (signIn)
//   { ok: false, stage, error }                      an agent answered, but not to this
//
//   node antigravity-probe.mjs
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { home, print, windows } from './lib.mjs'

const SERVICE = 'exa.language_server_pb.LanguageServerService'

async function call(hub, method, body = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 15_000)
  try {
    const r = await fetch(`http://127.0.0.1:${hub.httpPort}/${SERVICE}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-codeium-csrf-token': hub.csrfToken },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
    const text = await r.text()
    if (r.status !== 200) throw new Error(`${method} ${r.status}: ${text.slice(0, 300)}`)
    return text ? JSON.parse(text) : {}
  } finally {
    clearTimeout(timer)
  }
}

/** Where the app is installed, if it is. */
function installed() {
  const where = windows
    ? join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Programs', 'antigravity', 'Antigravity.exe')
    : [join(home, 'Applications', 'Antigravity.app'), '/Applications/Antigravity.app'].find(p => existsSync(p)) ?? '/Applications/Antigravity.app'
  return existsSync(where)
}

async function main() {
  // The discovery file and the helpers that read models live with the bridge.
  process.env.CLAUDEX_IMPORT = '1'
  const { agentFor, EFFORT_ORDER, modelsOf } = await import('./antigravity.mjs')
  const found = await agentFor()
  const hub = found.hub
  if (!hub) return print({ ok: true, running: false, installed: found.why !== 'missing' && installed(), signIn: found.why === 'signIn' })
  const done = code => {
    hub.stop?.()
    const after = ms => new Promise(then => setTimeout(then, ms))
    // Our own agent leaves first (one that lingers is ended by what stop() set going); the printed line has 200 ms to get out.
    void Promise.all([after(200), hub.own && Promise.race([hub.gone, after(4000)])]).then(() => process.exit(code))
  }
  let auth
  try {
    auth = await call(hub, 'GetAuthStatus')
  } catch (err) {
    const refused = err?.cause?.code === 'ECONNREFUSED'
    print(refused ? { ok: true, running: false, installed: installed() } : { ok: false, stage: 'auth', error: String(err?.message ?? err) })
    return done(0)
  }
  const signedIn = auth?.authResult?.hasValidAuth === true
  const out = { ok: true, running: true, own: Boolean(hub.own), installed: true, version: String(hub.lsVersion ?? ''), signedIn }
  try {
    const status = await call(hub, 'GetUserStatus')
    out.plan = status?.userStatus?.planStatus?.planInfo?.planName ?? null
  } catch {}
  try {
    // Google's own models, one row each with the efforts it comes in, and the default marked.
    const data = await call(hub, 'GetCascadeModelConfigData')
    const all = modelsOf(data).filter(m => /^(gemini|orchestrator)/i.test(m.name))
    const byId = new Map()
    for (const m of all) {
      const row = byId.get(m.id) ?? { id: m.id, name: m.name, efforts: [], images: m.images, quota: m.quota }
      if (m.effort && !row.efforts.includes(m.effort)) row.efforts.push(m.effort)
      byId.set(m.id, row)
    }
    const preferred = String(data?.defaultOverrideModelConfig?.modelOrAlias?.model ?? '')
    const defaultId = all.find(m => m.model === preferred)?.id
    out.models = [...byId.values()].map(r => ({
      ...r,
      efforts: r.efforts.sort((a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b)),
      defaultEffort: r.efforts.includes('medium') ? 'medium' : r.efforts[0],
      isDefault: r.id === defaultId,
    }))
  } catch (err) {
    out.models = []
    out.modelsError = String(err?.message ?? err)
  }
  try {
    const q = await call(hub, 'RetrieveUserQuotaSummary')
    out.usage = {
      groups: (q?.response?.groups ?? []).map(g => ({
        name: String(g.displayName ?? ''),
        buckets: (g.buckets ?? []).map(b => ({
          id: String(b.bucketId ?? ''),
          window: String(b.window ?? ''),
          label: String(b.displayName ?? ''),
          left: typeof b.remainingFraction === 'number' ? b.remainingFraction : null,
          resetsAt: b.resetTime ? Math.round(Date.parse(b.resetTime) / 1000) : null,
        })),
      })),
    }
  } catch {}
  print(out)
  done(0)
}

main().catch(err => print({ ok: false, stage: 'start', error: String(err?.message ?? err) }))
