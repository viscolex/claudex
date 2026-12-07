// Where Claudex's own Antigravity agent keeps its data: one folder for each conversation.
//
//   ~/.claude/claudex/gemini/threads/<conversation id>/   a conversation: its profile, its record, its files
//   ~/.claude/claudex/gemini/probe/                       the agent that only says what models and quota there are
//
// Up to 3.0.5 every agent shared one folder. Since Antigravity 2.35 an agent takes up, as it starts, every
// conversation in its folder that another one had not finished: two runs side by side (or a look at the quota
// while one ran) had the same work done twice. In a folder of its own a conversation is only ever its own run's.
// The folder also holds the run's permission rules, so what one conversation may read never reaches another.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { home } from './lib.mjs'

/** All of it; CLAUDEX_GEMINI_DIR moves it (tests, and trying a change without touching the real one). */
export const OWN_DIR = process.env.CLAUDEX_GEMINI_DIR || join(home, '.claude', 'claudex', 'gemini')
const THREADS = join(OWN_DIR, 'threads')
/** The folder all agents shared up to 3.0.5: its conversations move out as they are carried on. */
const SHARED = join(OWN_DIR, 'antigravity')
/** What a settled agent says about itself (the one-off migrations it has done): a new folder starts from it. */
const STATE = join(OWN_DIR, 'agent-state.pbtxt')
const STATE_NAME = 'antigravity_state.pbtxt'

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** A conversation's folder; nothing for an id that is not one. */
export const threadDir = id => (ID.test(String(id)) ? join(THREADS, String(id).toLowerCase()) : undefined)
export const PROBE_DIR = join(OWN_DIR, 'probe')

const readText = path => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return ''
  }
}
const readJson = path => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
}

/**
 * An agent's folder made ready: its profile with Antigravity's "Default" preset (its sandbox on, asking before
 * anything outside the project) and this run's rules, and the state a settled agent leaves. Without that state a
 * fresh agent redoes its migrations while it starts, and a conversation begun meanwhile is lost without a word.
 */
export function prepare(dir, rules) {
  mkdirSync(join(dir, 'config'), { recursive: true })
  mkdirSync(join(dir, 'antigravity'), { recursive: true })
  const file = join(dir, 'config', 'config.json')
  const now = readJson(file) ?? {}
  const settings = {
    ...now.userSettings,
    permissionGrantsV2Migrated: true,
    sandboxEnabledAtV2Migration: false,
    enableTerminalSandbox: true,
    permissionPreset: 'AGENT_PERMISSION_PRESET_DEFAULT',
    globalPermissionGrants: { ...(rules?.allow?.length ? { allow: rules.allow } : {}), ...(rules?.deny?.length ? { deny: rules.deny } : {}) },
  }
  writeFileSync(file, JSON.stringify({ ...now, userSettings: settings }, null, 2))
  const state = join(dir, 'antigravity', STATE_NAME)
  if (!existsSync(state)) {
    const from = [STATE, join(SHARED, STATE_NAME)].find(p => existsSync(p))
    if (from) cpSync(from, state)
  }
}

/** A run went well: what its agent had settled by then is what the next new folder starts from. */
export function keepState(dir) {
  const now = readText(join(dir, 'antigravity', STATE_NAME))
  if (now !== readText(STATE)) keepText(STATE, now)
}

/** Written beside and put in place whole: another run may be copying it this moment. */
function keepText(path, text) {
  if (!text.trim()) return
  const part = `${path}.${process.pid}`
  try {
    writeFileSync(part, text)
    renameSync(part, path)
  } catch {
    rmSync(part, { force: true })
  }
}

/** Whether a conversation is here to be carried on. */
export const hasThread = id => Boolean(threadDir(id) && existsSync(join(threadDir(id), 'antigravity', 'conversations', `${String(id).toLowerCase()}.db`)))

/** A file or folder to its new place: moved, or copied when something still holds it. */
function shift(from, to) {
  try {
    renameSync(from, to)
  } catch {
    cpSync(from, to, { recursive: true })
  }
}

/** A conversation from the folder all agents shared, moved into its own. */
export function adopt(id) {
  const dir = threadDir(id)
  if (!dir || hasThread(id) || !existsSync(join(SHARED, 'conversations', `${id}.db`))) return false
  mkdirSync(join(dir, 'antigravity', 'conversations'), { recursive: true })
  mkdirSync(join(dir, 'antigravity', 'brain'), { recursive: true })
  // Its side files first: the record itself last, so a move cut short leaves it to be tried again.
  for (const end of ['.db-wal', '.db-shm', '.db']) {
    const from = join(SHARED, 'conversations', `${id}${end}`)
    if (existsSync(from)) shift(from, join(dir, 'antigravity', 'conversations', `${id}${end}`))
  }
  const brain = join(SHARED, 'brain', id)
  if (existsSync(brain)) shift(brain, join(dir, 'antigravity', 'brain', id))
  return true
}

// ---------------------------------------------------------------------------
// What a conversation may read, kept with it: a later round still reads what an earlier one was given

const readsFile = dir => join(dir, 'reads.json')
export const readsOf = dir => {
  const list = readJson(readsFile(dir))
  return Array.isArray(list) ? list.filter(x => typeof x === 'string') : []
}
export function keepReads(dir, paths) {
  try {
    writeFileSync(readsFile(dir), JSON.stringify([...new Set(paths)].slice(-200)))
  } catch {}
}

// ---------------------------------------------------------------------------
// Old conversations are cleared: a month unused, or the longest unused once they take more than a gigabyte

const USED = 'used.json'
const KEEP_DAYS = 30
const KEEP_BYTES = 1024 * 1024 * 1024
/** A conversation from the last day is never cleared, whatever it takes. */
const FRESH_MS = 86_400_000

/** Marks a conversation as in use by this run. */
export function markUsed(dir, pid = process.pid) {
  try {
    writeFileSync(join(dir, USED), JSON.stringify({ pid, at: Date.now() }))
  } catch {}
}

const alive = pid => {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code === 'EPERM'
  }
}

async function sizeOf(path) {
  try {
    const s = await stat(path)
    if (!s.isDirectory()) return { bytes: s.size, at: s.mtimeMs }
    let bytes = 0
    // The folder's own time counts: one just made, still empty, is new, not ancient.
    let at = s.mtimeMs
    for (const e of await readdir(path, { withFileTypes: true })) {
      // A link is the size of itself: what it leads to is not ours.
      if (e.isSymbolicLink()) continue
      const inner = await sizeOf(join(path, e.name))
      bytes += inner.bytes
      at = Math.max(at, inner.at)
    }
    return { bytes, at }
  } catch (err) {
    // Gone meanwhile; or not to be read right now, so somebody has it: not old.
    return { bytes: 0, at: err?.code === 'ENOENT' ? 0 : Infinity }
  }
}

const namesIn = dir => {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

/** Whether a run has this conversation now. */
const inUse = (dir, now) => {
  const used = readJson(join(dir, USED))
  return alive(used?.pid) && now - (Number(used?.at) || 0) < 2 * FRESH_MS
}

/** Every conversation kept: its paths, its size, when it was last used, and whether a run has it now. */
async function kept(now) {
  const out = []
  for (const name of namesIn(THREADS)) {
    const dir = join(THREADS, name)
    const used = readJson(join(dir, USED))
    const { bytes, at } = await sizeOf(dir)
    out.push({ id: name, paths: [dir], bytes, at: Math.max(Number(used?.at) || 0, at), busy: inUse(dir, now) })
  }
  for (const name of namesIn(join(SHARED, 'conversations')).filter(n => n.endsWith('.db'))) {
    const id = name.slice(0, -3)
    const paths = [...['.db', '.db-wal', '.db-shm'].map(end => join(SHARED, 'conversations', `${id}${end}`)), join(SHARED, 'brain', id)].filter(p => existsSync(p))
    let bytes = 0
    let at = 0
    for (const p of paths) {
      const s = await sizeOf(p)
      bytes += s.bytes
      if (!p.includes(`${join('brain', id)}`)) at = Math.max(at, s.at)
    }
    out.push({ id, paths, bytes, at, busy: false })
  }
  return out
}

/** Which of these conversations go: never one in use, or used in the last day. */
export function toClear(list, now = Date.now(), { days = KEEP_DAYS, bytes = KEEP_BYTES } = {}) {
  const mayGo = list.filter(x => !x.busy && now - x.at > FRESH_MS)
  const gone = new Set(mayGo.filter(x => now - x.at > days * 86_400_000))
  let total = list.filter(x => !gone.has(x)).reduce((n, x) => n + x.bytes, 0)
  for (const x of mayGo.filter(y => !gone.has(y)).sort((a, b) => a.at - b.at)) {
    if (total <= bytes) break
    gone.add(x)
    total -= x.bytes
  }
  return [...gone]
}

/** Clears old conversations, once a day at most (the stamp says when); a round on a cleared one starts afresh, told what it was about. */
export async function clearOld(now = Date.now()) {
  const stamp = join(OWN_DIR, 'cleared.txt')
  try {
    if (now - statSync(stamp).mtimeMs < FRESH_MS) return { cleared: 0, bytes: 0 }
  } catch {}
  try {
    mkdirSync(OWN_DIR, { recursive: true })
    writeFileSync(stamp, new Date(now).toISOString())
  } catch {
    return { cleared: 0, bytes: 0 }
  }
  const gone = toClear(await kept(now), now)
  let bytes = 0
  let cleared = 0
  for (const x of gone) {
    // Looking through them all took a while: a run may have taken this one up since. Put aside first, whole: a
    // record somebody has open does not move, and then stays.
    const [first] = x.paths
    const aside = `${first}.gone`
    if (inUse(first, now) || (Number(readJson(join(first, USED))?.at) || 0) > now - FRESH_MS) continue
    try {
      if (!first.endsWith('.gone')) renameSync(first, aside)
    } catch {
      continue
    }
    for (const p of [aside, ...x.paths]) await rm(p, { recursive: true, force: true }).catch(() => undefined)
    bytes += x.bytes
    cleared++
  }
  // The shared folder goes with its last conversation; the state it held is kept first.
  if (existsSync(SHARED) && !namesIn(join(SHARED, 'conversations')).some(n => n.endsWith('.db')) && (await sizeOf(SHARED)).at < now - FRESH_MS) {
    if (!existsSync(STATE)) keepText(STATE, readText(join(SHARED, STATE_NAME)))
    await rm(SHARED, { recursive: true, force: true }).catch(() => undefined)
  }
  return { cleared, bytes }
}
