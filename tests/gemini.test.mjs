// Gemini's Node side: what a step says, what Gemini may read, and what each of its requests gets.
// Run with Node (node --test tests/gemini.test.mjs): the mod's own test runner loads no Node modules.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
import { bodyOf, isOver, pickModel, previewOf, responseTo, ruling, thoughtOf } from '../scripts/antigravity.mjs'
import { threadDir, toClear } from '../scripts/gemini-home.mjs'
import { isOpen, isPrivate, namedPaths, openPaths, privateIn, rulesFor, tooWide } from '../scripts/gemini-reads.mjs'

/** Enough of `expect` for these. */
const expect = got => ({
  toBe: want => assert.equal(got, want),
  toEqual: want => assert.deepEqual(got, want),
  toMatchObject: want => assert.partialDeepStrictEqual(got, want),
  toBeUndefined: () => assert.equal(got, undefined),
  toBeDefined: () => assert.notEqual(got, undefined),
  toContain: want => assert.ok(got?.includes(want), `${JSON.stringify(got)} has no ${want}`),
})

const step = (type, status = 'DONE', more = {}) => ({ type: `CORTEX_STEP_TYPE_${type}`, status: `CORTEX_STEP_STATUS_${status}`, ...more })
const said = (response, more = {}, metadata = {}) => step('PLANNER_RESPONSE', 'DONE', { customExtensions: { x: 1 }, plannerResponse: { response, ...more }, metadata })

/** A project and a neighbour folder on the real disk, gone again afterwards. */
function folders() {
  const root = mkdtempSync(join(tmpdir(), 'claudex-reads-'))
  const project = join(root, 'project')
  const other = join(root, 'film library')
  mkdirSync(join(project, 'src'), { recursive: true })
  mkdirSync(join(other, 'styles'), { recursive: true })
  writeFileSync(join(project, 'src', 'a.ts'), '')
  for (const name of ['README.md', '.env', join('styles', 'one.md')]) writeFileSync(join(other, name), '')
  return { root, project, other, done: () => rmSync(root, { recursive: true, force: true }) }
}

test("a step's body is the field named after its type, whatever comes before it (Antigravity 2.38 puts customExtensions first)", () => {
  expect(bodyOf(said('The answer.'))).toMatchObject({ response: 'The answer.' })
  expect(bodyOf(step('RUN_COMMAND', 'DONE', { customExtensions: {}, runCommand: { commandLine: 'git status' } }))).toEqual({ commandLine: 'git status' })
  // A type whose field has another name: the first that is the step's own.
  expect(bodyOf(step('NEW_KIND', 'DONE', { metadata: { a: 1 }, customExtensions: {}, somethingElse: { b: 2 } }))).toEqual({ b: 2 })
  expect(bodyOf(undefined)).toEqual({})
})

test('a tool call still running is read from the call itself', () => {
  const call = (name, args) => step('GENERIC', 'RUNNING', { metadata: { toolCall: { name, argumentsJson: JSON.stringify(args) } } })
  expect(previewOf(call('run_command', { CommandLine: 'npm test' }))).toEqual({ type: 'RUN_COMMAND', body: { commandLine: 'npm test' } })
  expect(previewOf(call('read_file', { Path: '/repo/a.ts' }))?.type).toBe('VIEW_FILE')
  expect(previewOf(call('ask_question', {}))).toBeUndefined()
})

test('a turn is over only with an answer: not between steps, and not on words said while a command still ran', () => {
  const at = s => new Date(1_790_000_000_000 + s * 1000).toISOString()
  const asked = step('USER_INPUT')
  expect(isOver([asked, said('Done.')])).toBe(true)
  expect(isOver([asked])).toBe(false)
  expect(isOver([asked, said('Let me look.', { toolCalls: [{ name: 'read_file' }] })])).toBe(false)
  expect(isOver([asked, said('Done.'), step('RUN_COMMAND', 'RUNNING')])).toBe(false)
  // An agent that came back marks the command cancelled and tells Gemini so: it is about to go on.
  expect(isOver([asked, said('Waiting.'), step('RUN_COMMAND', 'CANCELED'), step('SYSTEM_MESSAGE')])).toBe(false)
  // "I'll wait for it", and then the command ended.
  const command = step('RUN_COMMAND', 'DONE', { metadata: { completedAt: at(30) } })
  expect(isOver([asked, command, said("I'll wait for it.", {}, { completedAt: at(10) })])).toBe(false)
  expect(isOver([asked, command, said('It passed.', {}, { completedAt: at(33) })])).toBe(true)
})

test("Gemini's thoughts show as they grow: the first sentence of the latest paragraph", () => {
  expect(thoughtOf('First the cache is read here. More.\n\n**Checking the callers** of the cache now. And then some.')).toBe('Checking the callers of the cache now.')
  expect(thoughtOf('')).toBe('')
})

test('what the request names outside the project is open to Gemini, a folder with all in it; keys and whole drives never are', () => {
  const f = folders()
  try {
    const text = `Compare src/a.ts with ${join(f.other, 'README.md')}. Everything in "${f.other}" is yours to read; ${join(f.root, 'nothing-here')} is not there, and https://example.com/a/b is a page.`
    const named = namedPaths(text, f.project)
    expect(named.length).toBe(2)
    const open = openPaths([...named, join(f.other, '.env'), homedir()], f.project)
    expect(open.map(o => o.folder).sort()).toEqual([false, true])
    expect(isOpen(join(f.other, 'styles', 'one.md'), open)).toBe(true)
    expect(isOpen(join(f.other, '.env'), open)).toBe(false)
    expect(isOpen(join(f.root, 'else.md'), open)).toBe(false)
    const readOnly = rulesFor({ cwd: f.project, open, readOnly: true })
    expect(readOnly.allow.every(r => r.startsWith('read_file('))).toBe(true)
    expect(readOnly.deny).toContain('write_file(*)')
    expect(readOnly.deny.some(r => r.includes('.env'))).toBe(true)
    expect(rulesFor({ cwd: f.project, open: [], readOnly: false }).deny).toEqual([])
  } finally {
    f.done()
  }
  expect(tooWide(homedir())).toBe(true)
  expect(tooWide(join(homedir(), 'work', 'repo'))).toBe(false)
  for (const p of ['/x/.ssh/config', 'C:\\x\\.env.local', '/x/id_ed25519', '/x/server.pem', '/x/credentials.json']) expect(isPrivate(p)).toBe(true)
  for (const p of ['/x/.env.example', '/x/src/auth.ts', '/x/keyboard.md']) expect(isPrivate(p)).toBe(false)
})

test('every request Gemini makes has an answer: reads by what is open, writes never outside, the rest to the person', () => {
  const f = folders()
  try {
    const open = openPaths([join(f.other, 'README.md')], f.project)
    const ask = (action, target) => ({ kind: 'permission', spec: { resource: { action, target } } })
    const how = (a, writes = false) => ruling(a, { open, cwd: f.project, writes })
    expect(how(ask('read_file', join(f.other, 'README.md')))).toEqual({ allow: true })
    const other = how(ask('read_file', join(f.other, 'styles', 'one.md')))
    expect(other.put?.title).toContain('Gemini wants to read')
    expect(String(other.put?.folder)).toContain('styles')
    // A key is the person's to open, one file at a time.
    expect(how(ask('read_file', join(f.other, '.env'))).put?.folder).toBeUndefined()
    expect(how(ask('write_file', join(f.project, 'src', 'a.ts'))).refuse?.reason).toBe('This work is read-only')
    expect(how(ask('command', 'npm publish')).refuse).toBeDefined()
    expect(how(ask('command', 'npm publish'), true).put?.message).toBe('npm publish')
    expect(how(ask('read_url', 'https://example.com')).put).toBeDefined()
    // A kind nobody here knows is turned down rather than left to wait.
    expect(how({ kind: 'sendCommandInput', spec: {} }).refuse).toBeDefined()
  } finally {
    f.done()
  }
})

test("an answer to Gemini's own question picks the option it names, else goes as written", () => {
  const q = { question: 'Which colour?', options: [{ id: '1', text: 'Red' }, { id: '2', text: 'Green' }] }
  expect(responseTo(q, 'green.')).toMatchObject({ selectedOptionIds: ['2'] })
  expect(responseTo(q, 'Blue, and keep it dark')).toMatchObject({ writeInResponse: 'Blue, and keep it dark' })
})

test('the effort asked for, else the nearest the model comes in', () => {
  const models = ['low', 'medium', 'high'].map(effort => ({ id: 'gemini-4-carbon', effort, model: `M_${effort}` }))
  expect(pickModel(models, 'gemini-4-carbon', 'medium')).toMatchObject({ model: 'M_medium' })
  expect(pickModel(models, 'gemini-4-carbon', 'xhigh')).toMatchObject({ model: 'M_high' })
  expect(pickModel(models, 'gemini-4-argon', 'high')).toBeUndefined()
})

test("Gemini's old conversations go after a month, then the longest unused over the limit; never one in use or from today", () => {
  const now = 1_796_000_000_000
  const day = 86_400_000
  const c = (id, days, bytes, busy = false) => ({ id, paths: [], bytes, at: now - days * day, busy })
  const list = [c('old', 40, 1), c('busy', 50, 10, true), c('a', 9, 400), c('b', 5, 400), c('today', 0.5, 900)]
  expect(toClear(list, now, { days: 30, bytes: 1000 }).map(x => x.id)).toEqual(['old', 'a', 'b'])
  expect(toClear(list, now, { days: 30, bytes: 5000 }).map(x => x.id)).toEqual(['old'])
  // A conversation's folder comes from its id alone, and only from one that is an id.
  expect(threadDir('../../elsewhere')).toBeUndefined()
  expect(threadDir('9ba33e29-a898-498e-b0b9-4a0b9c2cbb2c')).toContain('9ba33e29')
})

test('the clean-up leaves what is new or in use: a folder just made and still empty, a run of now, a file changed since', () => {
  const dir = mkdtempSync(join(tmpdir(), 'claudex-home-'))
  const id = n => `${String(n).repeat(8)}-0000-4000-8000-000000000000`
  const long = (Date.now() - 60 * 86_400_000) / 1000
  const make = (n, { at, pid, empty } = {}) => {
    const d = join(dir, 'threads', id(n))
    mkdirSync(d, { recursive: true })
    if (empty) return
    writeFileSync(join(d, 'x.db'), 'x')
    writeFileSync(join(d, 'used.json'), JSON.stringify({ pid: pid ?? 0, at: at ?? long * 1000 }))
    for (const f of ['x.db', 'used.json']) utimesSync(join(d, f), long, long)
    utimesSync(d, long, long)
  }
  make(1)
  make(2, { empty: true })
  make(3, { at: Date.now() - 3600_000, pid: process.pid })
  make(4)
  utimesSync(join(dir, 'threads', id(4), 'x.db'), Date.now() / 1000, Date.now() / 1000)
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `import(${JSON.stringify(new URL('../scripts/gemini-home.mjs', import.meta.url).href)}).then(m => m.clearOld()).then(r => console.log(r.cleared))`], { env: { ...process.env, CLAUDEX_GEMINI_DIR: dir }, encoding: 'utf8' })
  expect(run.stdout.trim()).toBe('1')
  expect(readdirSync(join(dir, 'threads')).map(n => n[0]).sort()).toEqual(['2', '3', '4'])
  rmSync(dir, { recursive: true, force: true })
})

test('a folder opened by name keeps the keys in it closed, however deep, however their name is written; a link out of it too', () => {
  const root = mkdtempSync(join(tmpdir(), 'claudex-reads-'))
  const project = join(root, 'project')
  const mono = join(root, 'mono')
  for (const d of [project, join(mono, 'apps', 'api'), join(mono, 'apps', 'web'), join(mono, 'certs'), join(mono, 'node_modules', 'x'), join(mono, 'dist'), join(root, 'elsewhere')]) mkdirSync(d, { recursive: true })
  for (const f of ['README.md', '.env', 'prod.env', 'example.env', '.env.example', 'apps/api/.env', 'certs/server.pem', 'node_modules/x/a.key', 'dist/.env', 'apps/web/page.md']) writeFileSync(join(mono, f), 'x')
  symlinkSync(join(root, 'elsewhere'), join(mono, 'out'), 'junction')
  // Other ways to what is closed: a link to its folder, a link to that link's folder, a link to nothing.
  symlinkSync(join(mono, 'apps', 'api'), join(mono, 'certs', 'current'), 'junction')
  symlinkSync(join(mono, 'certs'), join(mono, 'again'), 'junction')
  symlinkSync(join(root, 'nothing'), join(mono, 'lost'), 'junction')
  symlinkSync(join(mono, 'apps', 'web'), join(mono, 'site'), 'junction')
  const slashes = p => p.replace(/\\/g, '/')
  const open = openPaths(namedPaths('Compare it with ' + mono + '.', project), project)
  expect(open.length).toBe(1)
  const top = slashes(open[0].path)
  const rules = rulesFor({ cwd: project, open })
  expect(rules.allow).toEqual(['read_file(' + top + ')'])
  for (const f of ['.env', 'prod.env', 'apps/api/.env', 'certs/server.pem', 'node_modules/x/a.key', 'dist/.env', 'out', 'certs/current', 'again', 'lost']) expect(rules.deny.includes('read_file(' + top + '/' + f + ')')).toBe(true)
  expect(rules.deny.some(r => /site|apps.web|README/.test(r))).toBe(false)
  for (const f of ['README.md', 'example.env', '.env.example', 'site/page.md']) expect(isOpen(join(mono, f), open)).toBe(true)
  for (const f of ['.env', 'apps/api/.env', 'prod.env', 'out/x.md']) expect(isOpen(join(mono, f), open)).toBe(false)
  if (process.platform === 'win32') for (const f of ['.env.', '.env ', 'certs/server.pem.', 'certs/server.pem::$DATA']) expect(isOpen(mono + '/' + f, open)).toBe(false)
  if (process.platform === 'win32') {
    const long = '\\\\?\\' + mono
    expect(isPrivate(long + '\\.env')).toBe(true)
    expect(isOpen(long + '\\.env', open)).toBe(false)
    expect(isOpen(long + '\\README.md', open)).toBe(true)
    expect(isPrivate('D:\\backup\\AppData\\Roaming')).toBe(true)
  }
  // Too big to look through, or not there to be: no rule opens it, and each file is asked about and answered here.
  expect(privateIn(mono, { entries: 3 })).toBeUndefined()
  expect(privateIn(join(root, 'nothing'))).toBeUndefined()
  // Only its fetched files are too many: they stay closed, and the rest opens.
  for (let i = 0; i < 60; i++) writeFileSync(join(mono, 'node_modules', 'x', i + '.js'), '')
  expect(privateIn(mono, { entries: 40 }).map(p => slashes(p).slice(top.length + 1)).filter(p => /node_modules/.test(p))).toEqual(['node_modules'])
  for (const f of ['oauth_creds.json', '.claude.json', '.envrc', 'gh/hosts.yml', 'infra/prod.tfvars']) expect(isPrivate('/x/' + f)).toBe(true)
  // Words that only begin like a folder that is there are not about it.
  mkdirSync(join(root, 'client'))
  expect(namedPaths('Write it to ' + join(root, 'client notes', 'draft.md'), project)).toEqual([])
  expect(namedPaths('Write it to ' + join(root, 'client') + ' and tell me.', project).length).toBe(1)
  rmSync(root, { recursive: true, force: true })
})

test('on a Mac a path with brackets is one path, and system folders and whole drives stay closed under any name', () => {
  // The rules for a Mac, read on any machine: the module is loaded with its platform.
  const code = [
    "Object.defineProperty(process, 'platform', { value: 'darwin' })",
    "const m = await import(process.argv[1])",
    "const wide = ['/etc', '/private/etc', '/private/var', '/Volumes', '/Volumes/Backup', '/Users'].map(m.tooWide)",
    "const starts = ['See /Users/me/Projects (old)/one.md', 'See /a/app/[slug]/page.tsx', 'See (/a/b.md)'].map(t => [...t.matchAll(m.STARTS)].length)",
    'console.log(JSON.stringify({ wide, starts, inner: m.tooWide("/Volumes/Backup/films") }))',
  ].join('\n')
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', code, new URL('../scripts/gemini-reads.mjs', import.meta.url).href], { encoding: 'utf8' })
  expect(JSON.parse(run.stdout)).toEqual({ wide: [true, true, true, true, true, true], starts: [1, 1, 1], inner: false })
})
