// What Gemini may read outside the project it works in.
//
// Antigravity asks before its agent reads a file outside the workspace, and headless there is nobody to ask: a
// run that reached for one waited forever. So the run's own request decides. A file or folder that Claude or the
// person named in it is open to Gemini (a folder with all it holds); everything else is put to the person, and
// refused when nobody answers. Never open by being named: a folder too wide to mean anything (a drive, the home
// folder, the system's own), and what looks like a key or a password. Quoted material (logs, web text) names
// nothing: the mod leaves it out of the words it hands over here.
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { home, windows } from './lib.mjs'

/** A path as these rules compare it: forward slashes, no slash at the end, and no case where the system has none. */
export const plain = p => {
  const s = tidy(p).replace(/(?<=.)\/+$/, '')
  return windows ? s.toLowerCase() : s
}

/**
 * A path with forward slashes, as the file system takes it: Windows drops dots and spaces at the end of a name and
 * reads "name::$DATA" as the file itself, so "server.pem." is server.pem; and "\\?\C:\x" is C:\x.
 */
function tidy(p) {
  const given = String(p ?? '').replace(/\\/g, '/')
  if (!windows) return given
  const s = given.replace(/^\/\/[?.]\/unc\//i, '//').replace(/^\/\/[?.]\//, '')
  const drive = /^[a-z]:/i.exec(s)?.[0] ?? ''
  return drive + s.slice(drive.length).split(':')[0].replace(/(?<=[^/. ])[. ]+(?=[/]|$)/g, '')
}

/** Where a path really leads (links and junctions followed), or the path itself when nothing is there yet. */
export function real(p) {
  const full = resolve(windows ? tidy(p) : String(p))
  try {
    return realpathSync.native(full)
  } catch {
    // Nothing there yet: what its folder really is still counts.
    const up = dirname(full)
    return up === full ? full : join(real(up), basename(full))
  }
}

/** Whether `p` is `folder` or somewhere below it. */
export function within(p, folder) {
  const a = plain(p)
  const b = plain(folder)
  return a === b || a.startsWith(b.endsWith('/') ? b : `${b}/`)
}

const SYSTEM = windows
  ? ['C:/Windows', 'C:/Program Files', 'C:/Program Files (x86)', 'C:/ProgramData', 'C:/Users']
  : ['/System', '/Library', '/Applications', '/Users', '/home', '/etc', '/usr', '/var', '/private', '/private/etc', '/private/var', '/private/tmp', '/Volumes', '/mnt', '/media', '/bin', '/sbin', '/opt', '/root', '/proc', '/sys', '/dev']
const HOME_WIDE = ['AppData', 'AppData/Local', 'AppData/Roaming', 'AppData/LocalLow', 'Library', 'Documents', 'Desktop', 'Downloads', '.claude', '.config', '.codex', '.gemini', '.local', '.cache']

/** A folder too wide to be opened by being named: a drive, the home folder or above it, the system's own, whole settings folders. */
export function tooWide(folder) {
  const p = plain(folder)
  if (/^([a-z]:)?$/i.test(p) || p === '/' || /^[a-z]:\/?$/i.test(p)) return true
  if (within(home, folder)) return true
  // A whole drive by another name: a Mac's volume, a share.
  if (/^\/(volumes|mnt|media)\/[^/]+$/i.test(p) || /^\/\/[^/]+(\/[^/]+)?$/.test(p)) return true
  if (SYSTEM.some(s => p === plain(s))) return true
  if (windows && within(folder, 'C:/Windows')) return true
  return HOME_WIDE.some(s => p === plain(join(home, s)))
}

const PRIVATE = [
  /(^|\/)\.(ssh|aws|gnupg|azure|kube|docker|password-store)(\/|$)/i,
  /(^|\/)\.env(?!\.(example|sample|template)$)(\.[^/]*)?$/i,
  /(^|\/)(?!(example|sample|template)\.env$)[^/]+\.env$/i,
  /(^|\/)(\.envrc|\.claude\.json|oauth_creds\.json|gh\/hosts\.ya?ml|service[-_]?account[^/]*\.json)$/i,
  /\.(tfstate(\.backup)?|tfvars)$/i,
  /(^|\/)(\.npmrc|\.pypirc|\.netrc|_netrc|\.git-credentials|\.pgpass|\.vault-token|key4\.db|login data|cookies)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.[^/]*)?$/i,
  /\.(pem|key|pfx|p12|ppk|kdbx?|keystore|jks)$/i,
  /(^|[-_./])(credentials?|secrets?|passwords?|passwd|auth)([-_.][^/]*)?\.(json|ya?ml|toml|ini|txt|cfg|conf|db)$/i,
  /(^|\/)token\.(json|txt|pickle)$/i,
  /\/appdata\/roaming(\/|$)/i,
]

/** What looks like a key, a password or a sign-in: only the person opens these. */
export const isPrivate = p => PRIVATE.some(re => re.test(tidy(p)))

const exists = p => {
  try {
    return existsSync(p)
  } catch {
    return false
  }
}
const isFolder = p => {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

/** Where a path in a sentence begins: a drive (also as Git Bash writes it), the home folder, a folder above, or, off Windows, the root. */
export const STARTS = windows
  ? /(?<![A-Za-z0-9])[A-Za-z]:[\\/](?![\\/])|(?<![\w~])~[\\/]|(?<![\w$])\$HOME[\\/]|%USERPROFILE%[\\/]|(?<![\w./\\])\.\.[\\/]|(?<=^|[\s"'`“‘(\[{=,])\/[a-z]\/(?=[\w.])/g
  : /file:\/\/(?=\/)|(?<![\w~])~\/|(?<![\w$])\$HOME\/|(?<![\w./])\.\.\/|(?<=^|[\s"'`“‘(\[{=,])\/(?=[\w.])/g

/** The path a piece of text begins with, as the system writes it; one from a file link has its %20s undone. */
function asPath(text, cwd, link) {
  let t = text.replace(/^file:\/\//i, '')
  if (link) {
    try {
      t = decodeURIComponent(t)
    } catch {}
  }
  if (/^~[\\/]/.test(t)) return join(home, t.slice(2))
  if (/^\$HOME[\\/]/.test(t)) return join(home, t.slice(6))
  if (/^%USERPROFILE%[\\/]/i.test(t)) return join(home, t.slice(14))
  if (windows && /^\/[a-z]\//.test(t)) return resolve(`${t[1]}:${t.slice(2)}`)
  return isAbsolute(t) ? resolve(t) : resolve(cwd, t)
}

/**
 * The files and folders a text names outside the project, each one that is really there. Paths hold spaces and
 * sentences follow them, so of the words after each start the longest run that exists is the path.
 */
export function namedPaths(text, cwd = process.cwd()) {
  const found = new Map()
  const words = String(text ?? '')
  const starts = [...words.matchAll(STARTS)].slice(0, 400)
  starts.forEach((m, i) => {
    const from = m.index
    const until = Math.min(words.length, from + 400, starts[i + 1]?.index ?? Infinity)
    const link = /file:\/\/\/?$/i.test(words.slice(Math.max(0, from - 8), from)) || /^file:/i.test(m[0])
    const quote = /["'`“‘]/.exec(words[from - 1] ?? '')?.[0]
    let chunk = words.slice(from, until)
    // It ends with the line, with what no path holds (a placeholder, a wildcard), or with the quote it began in.
    const stop = chunk.slice(m[0].length).search(/[\n\r\t<>|*?"`]/)
    if (stop >= 0) chunk = chunk.slice(0, m[0].length + stop)
    if (quote === "'" || quote === '‘' || quote === '“') {
      const end = chunk.slice(1).search(quote === "'" ? /'/ : quote === '‘' ? /’/ : /”/)
      if (end >= 0) chunk = chunk.slice(0, end + 1)
    }
    let best
    const ends = [...chunk.matchAll(/[\s,;:#()[\]{}'’”!]|\.(?=\s|$)|$/g)].map(x => x.index).filter(n => n > m[0].length)
    for (const n of [...new Set(ends)].slice(0, 40)) {
      const path = asPath(chunk.slice(0, n), cwd, link)
      if (!exists(path)) continue
      // "C:\work\client notes\draft.md", not there yet: that is no word about C:\work\client.
      const on = /^ [^\s\\/]+([\\/])/.exec(chunk.slice(n))?.[1]
      best = on && chunk.slice(0, n).includes(on) ? undefined : path
    }
    if (best && !within(best, cwd)) found.set(plain(best), best)
  })
  return [...found.values()]
}

/** Those of these paths that being named opens: { path, folder } each, links followed. */
export function openPaths(paths, cwd = process.cwd()) {
  const out = new Map()
  const here = real(cwd)
  for (const p of paths) {
    if (!p || !exists(p)) continue
    const path = real(p)
    const folder = isFolder(path)
    if (within(path, here) || isPrivate(path) || isPrivate(p) || (folder && (tooWide(path) || tooWide(p)))) continue
    out.set(plain(path), { path, folder })
  }
  return [...out.values()]
}

/** Whether a file Gemini asks for is among the open ones. */
export function isOpen(target, open) {
  const path = real(target)
  if (isPrivate(path) || isPrivate(target)) return false
  return open.some(o => (o.folder ? within(path, o.path) : plain(path) === plain(o.path)))
}

/** The folder worth opening whole for a file: its repository, else the folder it is in; nothing when that is too wide. */
export function folderOf(target) {
  const path = real(target)
  let at = isFolder(path) ? path : dirname(path)
  const near = at
  for (let i = 0; i < 12; i++) {
    if (tooWide(at)) break
    if (exists(join(at, '.git'))) return at
    const up = dirname(at)
    if (up === at) break
    at = up
  }
  return tooWide(near) || isPrivate(`${near}/`) ? undefined : near
}

/** Folders of made or fetched files, often huge: looked through last, and closed whole when that takes too long. */
const HEAVY = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'target', 'dist', '.next'])

/** Where a link leads, or nothing when that cannot be told. */
const leadsTo = path => {
  try {
    return realpathSync.native(path)
  } catch {
    return undefined
  }
}

/**
 * What stays closed when a folder is opened: the keys and passwords in it, wherever in it; a folder that cannot be
 * listed; and the links that lead out of it, to nobody knows where, or to something closed. Nothing (undefined) when
 * the folder cannot be looked through in a moment, or holds too many of them: then no rule can open it.
 */
export function privateIn(folder, { entries = 100_000, ms = 2500, most = 200 } = {}) {
  const top = real(folder)
  const closed = []
  const links = []
  const heavy = []
  /** One folder and all below it: false when it could not be finished. */
  const walk = (start, limits, aside) => {
    const todo = [start]
    let seen = 0
    while (todo.length) {
      const at = todo.pop()
      let list
      try {
        list = readdirSync(at, { withFileTypes: true })
      } catch (err) {
        if (at === top) return false
        if (err?.code !== 'ENOENT') closed.push(at)
        continue
      }
      seen += list.length
      if (seen > limits.entries || Date.now() > limits.until) return false
      for (const e of list) {
        const path = join(at, e.name)
        if (isPrivate(path)) closed.push(path)
        else if (e.isSymbolicLink()) links.push({ path, to: leadsTo(path) })
        else if (!e.isDirectory()) continue
        else if (aside && HEAVY.has(e.name)) aside.push(path)
        else todo.push(path)
      }
      if (closed.length > most) return false
    }
    return true
  }
  if (!walk(top, { entries, until: Date.now() + ms }, heavy)) return undefined
  const limits = { entries, until: Date.now() + ms / 2 }
  for (const path of heavy.sort((a, b) => Number(b.endsWith('.git')) - Number(a.endsWith('.git')))) {
    const before = [closed.length, links.length]
    if (walk(path, limits)) continue
    closed.length = before[0]
    links.length = before[1]
    closed.push(path)
  }
  // A link to a folder with a closed file in it is a second way to that file; and so is a link to such a link.
  const shut = l => !l.to || !within(l.to, top) || isPrivate(l.to) || closed.some(c => within(c, l.to) || within(l.to, c))
  for (let rest = links, found; ; rest = rest.filter(l => !found.includes(l))) {
    found = rest.filter(shut)
    closed.push(...found.map(l => l.path))
    if (closed.length > most) return undefined
    if (!found.length) return closed
  }
}

const rule = (action, path) => `${action}(${String(path).replace(/\\/g, '/')})`

/**
 * Antigravity's own permission rules for a run (its docs: "Agent permissions"). What is open is readable, by its
 * file tool and inside its command sandbox alike. A run that only reads may write nowhere: the rule that names the
 * project is the one its sandbox keeps commands to (a wildcard alone stops only the file tool). A folder is opened
 * with what must stay closed in it named; one too big to say that of has no rule, so the agent asks for each of its
 * files and isOpen answers.
 */
export function rulesFor({ cwd, open = [], readOnly = true }) {
  const allow = []
  const deny = readOnly ? ['write_file(*)', rule('write_file', cwd), rule('write_file', real(cwd))] : []
  for (const o of open) {
    const closed = o.folder ? privateIn(o.path) : []
    if (!closed) continue
    allow.push(rule('read_file', o.path))
    deny.push(...closed.map(p => rule('read_file', p)))
  }
  return { allow, deny: [...new Set(deny)] }
}

/** A path as a person reads it: from the project when inside it, ~ for the home folder. */
export function shown(path, cwd = process.cwd()) {
  const rel = relative(cwd, path)
  if (rel && !rel.startsWith('..') && !isAbsolute(rel)) return rel.replace(/\\/g, '/')
  return within(path, home) ? `~/${relative(home, path).replace(/\\/g, '/')}` : path
}
