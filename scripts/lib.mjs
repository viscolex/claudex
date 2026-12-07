// Shared by the mod's Node helpers: which system this is, where things live,
// running commands, and the one JSON line each helper prints. The helpers run
// the same on Windows and macOS; where the systems differ, each takes its own
// built-in tools.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const windows = process.platform === 'win32'
export const mac = process.platform === 'darwin'
export const home = process.env.USERPROFILE || process.env.HOME || homedir()

/** A PATH with this folder in it: last, so nothing the person has is hidden by it. */
export const withFolder = (path, folder, between = delimiter) => {
  const all = String(path ?? '').split(between).filter(Boolean)
  return (all.includes(folder) ? all : [...all, folder]).join(between)
}

// A Mac app's PATH has no Node in it, and what the helpers start may need one: a Codex CLI from npm is a Node script,
// and Codex starts MCP servers with npx. They get the folder of the Node that runs this.
if (!windows) process.env.PATH = withFolder(process.env.PATH, dirname(process.execPath))

/** The mod's version, as its manifest gives it: what Claudex tells Codex it is. */
export const VERSION = (() => {
  try {
    return String(JSON.parse(readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8')).version)
  } catch {
    return '0'
  }
})()

/** The Codex releases this version of Claudex was checked against (scripts/smoke.mjs says when the found one is newer). */
export const TESTED = { from: '0.164', to: '0.174' }

/** The helper's flags, as the mod passes them: -Name value. */
export function flags(argv = process.argv.slice(2)) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const m = /^-{1,2}([A-Za-z]+)$/.exec(argv[i])
    if (!m) continue
    out[m[1].toLowerCase()] = argv[i + 1] ?? ''
    i++
  }
  return out
}

/** The one JSON line a helper prints. */
export function print(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`)
}

/** A picture over this is sent as a smaller JPEG copy: models see it as well, and a conversation's pictures add up. */
export const PICTURE_BYTES = 1_500_000
/** The copy's longest side and most bytes. */
const PICTURE_SIDE = 2048
const PICTURE_BUDGET = 900_000
/** Where the copies live, and how long and how much of them are kept: a copy not sent for a week goes, and past 300 MB the least recently sent go first. */
const SENT_DIR = join(home, '.claude', 'claudex', 'sent')
const SENT_DAYS = 7
const SENT_BYTES = 300 * 1024 * 1024

/** Clears out old copies: those not sent for a week, then the least recently sent until the folder is under 300 MB. */
export function pruneSent(now = Date.now()) {
  let files = []
  try {
    for (const n of readdirSync(SENT_DIR)) {
      if (!n.endsWith('.jpg')) continue
      const p = join(SENT_DIR, n)
      let st
      try {
        st = statSync(p)
      } catch {
        // Renamed or removed meanwhile (another bridge's copy landing): not ours to count.
        continue
      }
      // A copy still being made, or left by a shrink that was killed: gone after an hour, never counted.
      if (n.endsWith('.part.jpg')) {
        if (now - st.mtimeMs > 3_600_000) rmSync(p, { force: true })
        continue
      }
      files.push({ p, at: st.mtimeMs, bytes: st.size })
    }
  } catch {
    return { removed: 0, kept: 0, bytes: 0 }
  }
  const gone = new Set()
  for (const f of files) if (now - f.at > SENT_DAYS * 86_400_000) gone.add(f)
  let total = files.filter(f => !gone.has(f)).reduce((n, f) => n + f.bytes, 0)
  for (const f of files.filter(x => !gone.has(x)).sort((a, b) => a.at - b.at)) {
    if (total <= SENT_BYTES) break
    gone.add(f)
    total -= f.bytes
  }
  for (const f of gone) {
    try {
      rmSync(f.p, { force: true })
    } catch {}
  }
  return { removed: gone.size, kept: files.length - gone.size, bytes: total }
}

/**
 * The pictures as a model is sent them: each over PICTURE_BYTES as a JPEG copy at most 2048 px on its longest
 * side and about 900 KB (System.Drawing on Windows, sips on a Mac), kept in ~/.claude/claudex/sent and made once
 * per version of the file; the rest as they are. A conversation keeps every earlier round's pictures, and
 * OpenAI takes at most 512 MiB of pictures in one request: seven rounds of 5-8 MB screenshots went past it.
 * A picture that cannot be copied (another system, a format the tools do not read) goes as it is.
 */
export async function compactPictures(paths) {
  const out = []
  for (const path of paths) {
    let size = 0
    let mtime = 0
    try {
      const st = statSync(path)
      size = st.size
      mtime = st.mtimeMs
    } catch {
      out.push({ path, bytes: 0, from: path })
      continue
    }
    if (size <= PICTURE_BYTES || !(windows || mac)) {
      out.push({ path, bytes: size, from: path })
      continue
    }
    const key = createHash('sha1').update(`${path}|${size}|${mtime}`).digest('hex').slice(0, 16)
    const copy = join(SENT_DIR, `${key}.jpg`)
    try {
      // A copy sent again counts as fresh, so the cleanup keeps what is in use.
      if (wholeJpeg(copy)) utimesSync(copy, new Date(), new Date())
      else {
        mkdirSync(dirname(copy), { recursive: true })
        // Made under a name of its own and moved into place whole: two bridges shrinking the same picture
        // (a council of three) never send a half-written copy, and a killed shrink leaves no broken one.
        const part = join(SENT_DIR, `${key}.${process.pid}.${Date.now()}.part.jpg`)
        if (windows) {
          const script = join(dirname(fileURLToPath(import.meta.url)), 'thumb.ps1')
          const spec = Buffer.from(JSON.stringify([{ name: 'sent', out: part, max: PICTURE_SIDE, quality: 88, budget: PICTURE_BUDGET, floor: 62, shrink: true }]), 'utf8').toString('base64')
          await runAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-In', path, '-Spec', spec], 60_000)
        } else {
          await runAsync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '84', '-Z', String(PICTURE_SIDE), path, '--out', part], 60_000)
        }
        if (wholeJpeg(part)) renameSync(part, copy)
        else rmSync(part, { force: true })
      }
      const bytes = wholeJpeg(copy) ? statSync(copy).size : 0
      if (bytes > 0 && bytes < size) {
        out.push({ path: copy, bytes, from: path })
        continue
      }
    } catch {}
    out.push({ path, bytes: size, from: path })
  }
  if (out.some(x => x.path !== x.from)) pruneSent()
  return out
}

/** Whether a file is a whole JPEG: its start and end markers both there. */
function wholeJpeg(path) {
  try {
    const st = statSync(path)
    if (st.size < 4) return false
    const fd = openSync(path, 'r')
    try {
      const head = Buffer.alloc(2)
      const tail = Buffer.alloc(2)
      readSync(fd, head, 0, 2, 0)
      readSync(fd, tail, 0, 2, st.size - 2)
      return head[0] === 0xff && head[1] === 0xd8 && tail[0] === 0xff && tail[1] === 0xd9
    } finally {
      closeSync(fd)
    }
  } catch {
    return false
  }
}

/** Runs a command without blocking: its exit code, or -1 when it would not start or ran out of time. */
function runAsync(cmd, args, timeoutMs) {
  return new Promise(resolve => {
    let child
    try {
      child = spawn(cmd, args, { windowsHide: true, stdio: 'ignore' })
    } catch {
      return resolve(-1)
    }
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {}
      resolve(-1)
    }, timeoutMs)
    child.on('error', () => {
      clearTimeout(timer)
      resolve(-1)
    })
    child.on('exit', code => {
      clearTimeout(timer)
      resolve(code ?? -1)
    })
  })
}

/** Whether a failure is a request over OpenAI's limit on pictures (a conversation that kept too many of them). */
export function picturesOverLimit(text) {
  return /image data[^.]*exceeds|byte limit for a single|too many images/i.test(String(text ?? ''))
}

/** Runs a command: its exit code, its output and its error output. */
export function run(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...options })
  return { code: r.status ?? (r.error ? -1 : 0), out: r.stdout ?? '', err: r.stderr || (r.error ? String(r.error) : '') }
}

/** git, throwing with its last words when it fails (it reports progress on stderr, so the exit code decides). */
export function git(args) {
  const r = run('git', args)
  if (r.code !== 0) throw new Error(`git ${args.join(' ')}: ${(r.err || r.out).trim().split(/\r?\n/).slice(-3).join(' ')}`)
  return r.out
}

/** A PowerShell one-off on Windows: its output. */
export function powershell(command) {
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command]).out
}

/**
 * Where a command is. On a Mac, apps start with a short PATH, so a login
 * shell is asked for the person's own.
 */
export function which(name) {
  if (windows) {
    const r = run('where', [name])
    return r.code === 0 ? r.out.split(/\r?\n/).find(Boolean)?.trim() : undefined
  }
  for (const shell of ['/bin/zsh', '/bin/bash']) {
    if (!existsSync(shell)) continue
    const r = run(shell, ['-lc', `command -v ${name}`])
    const found = r.out.trim().split('\n').pop()
    if (r.code === 0 && found?.startsWith('/')) return found
  }
  return undefined
}

/**
 * Where the Codex CLI sits inside the Codex app's resources: beside them (Windows, and the Mac app while it
 * was Codex.app), or in the codex-cli folder the Mac app has kept it in since it became ChatGPT.app.
 */
const CLI_IN_APP = windows ? [['codex.exe']] : [['codex'], ['bin', 'codex'], ['codex-cli', 'bin', 'codex']]

/** The Codex CLI inside an app's resources, when it is there. */
export function cliIn(resources) {
  for (const rel of CLI_IN_APP) {
    const p = join(resources, ...rel)
    if (existsSync(p)) return p
  }
  return undefined
}

/**
 * The resources of the apps that may be the Codex app on a Mac, in the order they are tried. The app was
 * Codex.app; it is now ChatGPT.app (still com.openai.codex), and a Mac that moved over may have both: today's
 * first. The older ChatGPT chat app has the same name and no Codex CLI inside, so a folder counts only when
 * cliIn finds the CLI in it.
 */
export function macCodexApps(homeDir = home) {
  return ['ChatGPT.app', 'Codex.app'].flatMap(app => ['/Applications', join(homeDir, 'Applications')].map(at => join(at, app, 'Contents', 'Resources')))
}

/** The Codex app's own folder of resources (its CLI and its art), when it is installed. */
export function codexApp() {
  if (windows) {
    const at = powershell("(Get-AppxPackage -Name 'OpenAI.Codex*' -ErrorAction SilentlyContinue | Where-Object { Test-Path (Join-Path $_.InstallLocation 'app/resources/codex.exe') } | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation").trim()
    const resources = at ? join(at, 'app', 'resources') : ''
    return resources && existsSync(resources) ? resources : undefined
  }
  if (mac) return macCodexApps().find(resources => cliIn(resources))
  return undefined
}

/** The Codex CLI: the one inside the Codex app (it moves with every update), else one on PATH. */
export function findCodex() {
  const app = codexApp()
  const inApp = app && cliIn(app)
  if (inApp) return inApp
  if (windows) {
    const found = which('codex.exe') ?? which('codex')
    // npm installs a script (codex, codex.cmd) that cannot be started without a shell; the package's own
    // codex.exe sits under its folder: that is the one to run.
    if (found && !/\.exe$/i.test(found)) {
      const vendor = join(dirname(found), 'node_modules', '@openai', 'codex', 'vendor')
      try {
        for (const triple of readdirSync(vendor)) {
          const exe = join(vendor, triple, 'codex', 'codex.exe')
          if (existsSync(exe)) return exe
        }
      } catch {}
    }
    return found
  }
  const found = which('codex')
  if (found) return found
  // Beside Node: where npm puts it under nvm and the like, which a login shell may not know.
  for (const p of [join(dirname(process.execPath), 'codex'), '/opt/homebrew/bin/codex', '/usr/local/bin/codex', join(home, '.local', 'bin', 'codex')]) {
    if (existsSync(p)) return p
  }
  return undefined
}

/** Opens a file, folder or link the way the system does. */
export function openWithSystem(target) {
  if (windows) return run('explorer.exe', [target])
  return run(mac ? 'open' : 'xdg-open', [target])
}

// ---------------------------------------------------------------------------
// A task's dependencies: linked in from the main checkout, never copied.
//
// A Codex task's worktree has no installed packages. When the repository's own
// are installed and git ignores them, the worktree gets a link to them (a
// junction on Windows, which needs no admin rights; a directory symlink on
// macOS and Linux), so Codex can run the project's tests. `git worktree remove`
// deletes THROUGH such a link, so every removal unlinks them first (unlinkDeps).

/** The folders a task may link in from the main checkout. */
export const DEP_LINKS = ['node_modules']

/** Links the main checkout's installed, git-ignored dependency folders into a worktree: the names linked. */
export function linkDeps(repo, worktree) {
  const linked = []
  for (const name of DEP_LINKS) {
    const from = join(repo, name)
    const to = join(worktree, name)
    try {
      if (!existsSync(from) || existsSync(to)) continue
      // Only what git ignores: a link git tracked would land in the task's diff.
      if (run('git', ['-C', repo, 'check-ignore', '-q', name]).code !== 0) continue
      symlinkSync(from, to, windows ? 'junction' : 'dir')
      // A `node_modules/` rule matches the folder but not a symlink to it (macOS), so git
      // may list the link here: stageTask in the hooks takes it back out of the index before any diff.
      linked.push(name)
    } catch {}
  }
  return linked
}

/** Removes the dependency links from a worktree, leaving what they point at alone: run before any removal.
 *  Fails closed: a link that cannot be removed throws, so the caller never deletes through it. */
export function unlinkDeps(worktree) {
  for (const name of DEP_LINKS) {
    const p = join(worktree, name)
    let stat
    try {
      stat = lstatSync(p)
    } catch (err) {
      if (err?.code === 'ENOENT') continue
      throw new Error(`Could not inspect ${p}, so the worktree was left in place: ${err?.message ?? err}`)
    }
    if (!stat.isSymbolicLink()) continue
    try {
      unlinkSync(p)
    } catch (err) {
      throw new Error(`Could not remove the dependency link ${p}, so the worktree was left in place: ${err?.message ?? err}`)
    }
    if (existsSync(p)) throw new Error(`The dependency link ${p} is still there, so the worktree was left in place.`)
  }
}
