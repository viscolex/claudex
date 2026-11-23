// Gives a Codex task its own git worktree: a copy of the repository at HEAD
// with the user's uncommitted changes (tracked and new files) carried over and
// committed as the task's base, so the task's diff is Codex's work alone.
// Then the main checkout's installed dependencies are linked in (see linkDeps)
// and the project's own checks are listed, so Codex can verify its work.
// Prints one JSON line.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'
import { flags, git, home, linkDeps, print, unlinkDeps } from './lib.mjs'

/** The project's own checks, as commands Codex can run: package.json scripts first, then other toolchains'. */
function checksOf(repo) {
  const checks = []
  try {
    const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'))
    const runner = existsSync(join(repo, 'pnpm-lock.yaml')) ? 'pnpm' : existsSync(join(repo, 'yarn.lock')) ? 'yarn' : existsSync(join(repo, 'bun.lockb')) || existsSync(join(repo, 'bun.lock')) ? 'bun' : 'npm'
    for (const name of Object.keys(pkg.scripts ?? {})) {
      if (!/^(test|tests|lint|typecheck|type-check|check|tsc|test:[\w-]+|lint:[\w-]+)$/.test(name)) continue
      checks.push(runner === 'npm' && name === 'test' ? 'npm test' : runner === 'yarn' ? `yarn ${name}` : `${runner} run ${name}`)
    }
  } catch {}
  if (existsSync(join(repo, 'Cargo.toml'))) checks.push('cargo test --offline')
  if (existsSync(join(repo, 'go.mod'))) checks.push('go test ./...')
  if (existsSync(join(repo, 'pyproject.toml')) || existsSync(join(repo, 'pytest.ini'))) checks.push('pytest')
  return checks.slice(0, 12)
}

/** Folders never copied for a named path: dependencies and version control. */
const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', 'target', '.next', 'dist-cache'])
/** What named paths bring along at most, per file and in all: a new file is committed into the task's base, and worktrees share the repository's object store. */
const NAMED_FILE_MAX = 50 * 1024 * 1024
const NAMED_TOTAL_MAX = 500 * 1024 * 1024

/**
 * The files and folders the task names, copied into the worktree where they are missing: new files over the 5 MB
 * a stray file may have, and what git ignores or excludes (.gitignore, .git/info/exclude), which a plain copy of
 * the changes leaves out. Within the repository only; dependencies and .git never; bounded in size.
 */
function copyNamed(repo, worktree, names) {
  const out = { copied: 0, bytes: 0, skipped: [], more: 0 }
  const skip = rel => (out.skipped.length < 40 ? out.skipped.push(rel) : out.more++)
  const visit = (from, to, rel) => {
    let stat
    try {
      // Links are not followed: a junction loop or a link out of the repository would run away.
      stat = lstatSync(from)
    } catch {
      return
    }
    if (stat.isSymbolicLink()) return
    if (stat.isDirectory()) {
      if (SKIP_DIRS.has(basename(from))) return
      let names = []
      try {
        names = readdirSync(from)
      } catch {
        return skip(rel)
      }
      for (const name of names) visit(join(from, name), join(to, name), join(rel, name))
      return
    }
    if (!stat.isFile() || existsSync(to)) return
    // Past the cap, the rest is only counted: no list of tens of thousands.
    if (stat.size > NAMED_FILE_MAX || out.bytes + stat.size > NAMED_TOTAL_MAX) return skip(rel)
    try {
      mkdirSync(dirname(to), { recursive: true })
      copyFileSync(from, to)
      out.copied++
      out.bytes += stat.size
    } catch {
      // A file another program holds (EBUSY) is left out, not the whole task.
      skip(rel)
    }
  }
  for (const name of names) {
    const from = isAbsolute(name) ? name : join(repo, name)
    const rel = relative(repo, from)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) continue
    visit(from, join(worktree, rel), rel)
  }
  return out
}

const { repo: asked, id, files } = flags()
let worktree = ''
let repo = asked
try {
  if (!asked || !id) throw new Error('usage: node task.mjs -Repo <repo> -Id <id>')
  // The repository's root, even when the chat works in a folder inside it: the worktree is the whole repository.
  repo = git(['-C', asked, 'rev-parse', '--show-toplevel']).trim().split(/\r?\n/).pop() || asked
  // Not under the app's own data folders: Windows redirects a Store app's
  // writes there, so other programs would not find the worktree at its path.
  const base = join(home, '.claude', 'claudex')
  worktree = join(base, 'worktrees', id)
  const patches = join(base, 'patches')
  mkdirSync(patches, { recursive: true })
  if (existsSync(worktree)) {
    unlinkDeps(worktree)
    rmSync(worktree, { recursive: true, force: true })
  }
  // A worktree of this id git still has on its books (its folder gone): forgotten, so it can be made again.
  try {
    git(['-C', repo, 'worktree', 'prune'])
  } catch {}

  git(['-C', repo, 'worktree', 'add', '--detach', worktree, 'HEAD'])

  // Tracked changes, as a binary patch git writes itself.
  const carry = join(patches, `${id}.carry.patch`)
  git(['-C', repo, 'diff', 'HEAD', '--binary', `--output=${carry}`])
  if (statSync(carry).size > 0) git(['-C', worktree, 'apply', '--whitespace=nowarn', carry])
  rmSync(carry, { force: true })

  // New files that are not ignored, up to 5 MB each.
  const untracked = git(['-C', repo, 'ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean)
  let copied = 0
  for (const rel of untracked) {
    const from = join(repo, rel)
    try {
      const stat = statSync(from)
      if (!stat.isFile() || stat.size > 5 * 1024 * 1024) continue
    } catch {
      continue
    }
    const to = join(worktree, rel)
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, to)
    copied++
  }

  // What the task names, whatever git thinks of it.
  let named = []
  try {
    named = JSON.parse(files || '[]')
  } catch {}
  const brought = copyNamed(repo, worktree, Array.isArray(named) ? named.map(String) : [])

  git(['-C', worktree, 'add', '-A'])
  git(['-C', worktree, '-c', 'user.name=Codex task', '-c', 'user.email=codex-task@localhost', 'commit', '-q', '--no-verify', '--allow-empty', '-m', 'Codex task base'])
  const head = git(['-C', worktree, 'rev-parse', 'HEAD']).trim().split(/\r?\n/).pop()

  // After the base commit, and only what git ignores: the links never reach the task's diff.
  const linked = linkDeps(repo, worktree)
  print({ ok: true, worktree, base: head, patch: join(patches, `${id}.patch`), carried: copied, named: brought, linked, checks: checksOf(repo) })
} catch (err) {
  // Nothing half-made is left behind, but only once its dependency links are undone: removing it through a live
  // link into the main checkout's node_modules would delete the user's own packages. If they cannot be undone,
  // the half-made worktree stays and the error says so.
  let left = ''
  if (worktree && existsSync(worktree)) {
    try {
      unlinkDeps(worktree)
      try {
        git(['-C', repo, 'worktree', 'remove', '--force', worktree])
      } catch {
        rmSync(worktree, { recursive: true, force: true })
      }
    } catch (unlinkErr) {
      left = ` The half-made worktree at ${worktree} was kept: its dependency links could not be undone (${unlinkErr instanceof Error ? unlinkErr.message : String(unlinkErr)}).`
    }
  }
  print({ ok: false, error: `${err instanceof Error ? err.message : String(err)}${left}` })
}
