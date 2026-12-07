// The Gemini bridge against a stand-in for Antigravity's agent: a small local server that plays one course of
// events (no model, no network). It shows what a run does when a command is left running, an answer gets lost on
// its way, the agent cannot be read for a while, or Gemini's last words are no answer.
//
//   node --test tests/gemini-bridge.test.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const BRIDGE = fileURLToPath(new URL('../scripts/antigravity.mjs', import.meta.url))
const SCHEMA = fileURLToPath(new URL('../schemas/reply.schema.json', import.meta.url))
const ANSWER = '{"verdict":"approve","summary":"THE ANSWER","findings":[],"responses":[],"answer":null}'

const iso = () => new Date().toISOString()
const step = (type, status, { metadata, ...body } = {}) => ({ type: `CORTEX_STEP_TYPE_${type}`, status: `CORTEX_STEP_STATUS_${status}`, metadata: { createdAt: iso(), ...metadata }, ...body })
const says = (response, toolCalls) => step('PLANNER_RESPONSE', 'DONE', { plannerResponse: { response, ...(toolCalls ? { toolCalls } : {}) }, metadata: { completedAt: iso() } })
const told = () => step('USER_INPUT', 'DONE', { userInput: {} })
const running = (commandLine, more = {}) => step('RUN_COMMAND', 'RUNNING', { runCommand: { commandLine, combinedOutput: { full: 'ready' } }, ...more })
const asksFor = path => step('GENERIC', 'WAITING', { metadata: { sourceTrajectoryStepInfo: { trajectoryId: 't', stepIndex: 2 } }, requestedInteraction: { permission: { resource: { action: 'read_file', target: path } } } })

/**
 * Runs the bridge against a course of events. `play(a)` gets the agent: `a.steps` (what the conversation holds),
 * `a.idle` (what it says when asked whether it is idle), and may set `a.onSend`, `a.onAnswer` and `a.onRead`.
 */
async function run(play, { named = '', press = true, env = {} } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'claudex-bridge-'))
  const project = join(home, 'project')
  const other = join(home, 'other')
  const inbox = join(home, 'inbox')
  const daemon = join(home, '.gemini', 'antigravity', 'daemon')
  for (const d of [project, other, daemon]) mkdirSync(d, { recursive: true })
  for (const f of ['a.md', 'b.md']) writeFileSync(join(other, f), '')
  const a = { steps: [], idle: { timedOut: true }, sends: [], answers: [], cancels: 0, other, home }
  play(a)
  const timers = []
  a.later = (ms, fn) => timers.push(setTimeout(fn, ms))
  const server = createServer((q, r) => {
    let body = ''
    q.on('data', d => (body += d))
    q.on('end', () => {
      const b = JSON.parse(body || '{}')
      const res = (code, v) => {
        r.writeHead(code, { 'Content-Type': 'application/json' })
        r.end(JSON.stringify(v))
      }
      switch (q.url.split('/').pop()) {
        case 'GetCascadeModelConfigData':
          return res(200, { clientModelConfigs: [{ label: 'Gemini 4 Neon (High)', modelOrAlias: { model: 'M1' } }] })
        case 'StartCascade':
          return res(200, { cascadeId: b.cascadeId })
        case 'SendUserCascadeMessage':
          a.sends.push({ at: Date.now(), text: b.items[0].text })
          a.onSend(a.sends.length)
          return res(200, {})
        case 'GetCascadeTrajectorySteps':
          if (a.onRead && !a.onRead()) return res(500, { message: 'trajectory is being loaded' })
          return res(200, { steps: a.steps.slice(b.stepOffset ?? 0) })
        case 'WaitForConversationFullyIdle':
          return void setTimeout(() => res(200, a.idle), 300)
        case 'HandleCascadeUserInteraction':
          a.answers.push(b.interaction)
          if (a.onAnswer && !a.onAnswer(a.answers.length, b.interaction)) return res(500, { message: 'step is still settling' })
          return res(200, {})
        case 'CancelCascadeInvocation':
          a.cancels++
          return res(200, {})
        default:
          return res(200, {})
      }
    })
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  const port = server.address().port
  writeFileSync(join(daemon, `hub_${port}.json`), JSON.stringify({ httpPort: port, csrfToken: 'x', lsVersion: 'stand-in' }))
  const child = spawn(process.execPath, [BRIDGE, '-Id', 'TEST', '-Cwd', project, '-Model', 'gemini-4-neon', '-Effort', 'high', '-Sandbox', 'read-only', '-Schema', SCHEMA, '-Inbox', inbox, '-PermitWait', '20000', '-Envelope', '1'], {
    env: { ...process.env, USERPROFILE: home, HOME: home, LOCALAPPDATA: join(home, 'none'), CLAUDEX_GEMINI_DIR: join(home, 'gemini'), CLAUDEX_LEFT_MS: '2000', ...env },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  child.stdin.end(JSON.stringify({ prompt: 'Review it.', named: typeof named === 'function' ? named(a) : named }))
  const events = []
  let buf = ''
  child.stdout.on('data', d => {
    buf += d
    for (let nl; (nl = buf.indexOf('\n')) >= 0; buf = buf.slice(nl + 1)) {
      const e = JSON.parse(buf.slice(0, nl))
      events.push(e)
      if (press && e.type === 'permit' && !e.refused) setTimeout(() => writeFileSync(join(inbox, `${events.length}.json`), JSON.stringify({ type: 'permit', call: e.call_id, allow: true })), 200)
    }
  })
  const limit = setTimeout(() => child.kill(), 45_000)
  await new Promise(done => child.on('exit', done))
  clearTimeout(limit)
  for (const t of timers) clearTimeout(t)
  server.closeAllConnections()
  server.close()
  rmSync(home, { recursive: true, force: true, maxRetries: 5 })
  const last = events.at(-1)
  const answers = events.filter(e => e.item?.phase === 'final_answer').map(e => e.item.text)
  return { a, events, last, answers, permits: events.filter(e => e.type === 'permit') }
}

const together = { concurrency: true }
test('the Gemini bridge', together, async t => {
  await Promise.all([
    t.test('a server left running, logging or not, does not hold up a finished answer', async () => {
      for (const daemon of [true, false]) {
        const { a, last, answers } = await run(a => {
          a.onSend = () => {
            const dev = running('npm run dev', daemon ? { taskDetails: { isDaemon: true } } : {})
            a.steps = [told(), says('', [{ name: 'run_command' }]), dev, says(ANSWER)]
            if (daemon) a.idle = {}
            a.log = setInterval(() => (dev.runCommand.combinedOutput.full += '\nGET / 200'), 200)
          }
        })
        clearInterval(a.log)
        assert.equal(last.type, 'turn.completed')
        assert.deepEqual(answers, [ANSWER])
        assert.equal(a.cancels, 1, 'what it left running is ended')
      }
    }),
    t.test("the person's answer is kept until it has arrived, and they are asked once", async () => {
      const { a, last, permits } = await run(a => {
        a.onSend = () => (a.steps = [told(), says('', [{ name: 'read_file' }]), asksFor(join(a.other, 'a.md'))])
        a.onAnswer = n => {
          if (n === 1) return false
          a.steps = [...a.steps.slice(0, 2), step('VIEW_FILE', 'DONE', { viewFile: {} }), says(ANSWER)]
          a.idle = {}
          return true
        }
      })
      assert.equal(last.type, 'turn.completed')
      assert.equal(permits.length, 1)
      assert.equal(a.answers.length, 2)
      assert.ok(a.answers.every(x => x.permission.allow))
    }),
    t.test('one step that asks for a second thing gets a second answer', async () => {
      const { last, permits, a } = await run(
        a => {
          a.onSend = () => (a.steps = [told(), says('', [{ name: 'read_file' }]), asksFor(join(a.other, 'a.md'))])
          a.onAnswer = n => {
            if (n === 1) a.steps = [...a.steps.slice(0, 2), asksFor(join(a.home, 'else.md'))]
            else {
              a.steps = [...a.steps.slice(0, 2), step('VIEW_FILE', 'DONE', { viewFile: {} }), says(ANSWER)]
              a.idle = {}
            }
            return true
          }
        },
        { named: a => join(a.other, 'a.md') },
      )
      assert.equal(last.type, 'turn.completed')
      assert.equal(permits.length, 1, 'the first is open by name; only the second is asked')
      assert.equal(a.answers.length, 2)
    }),
    t.test('"I will wait" before an error is no answer: the run fails with the error', async () => {
      const { last, answers } = await run(a => {
        a.onSend = () => {
          a.steps = [told(), says('', [{ name: 'run_command' }]), running('npm test'), says("I'll wait for the tests to finish.")]
          a.later(1500, () => {
            a.steps[2] = step('RUN_COMMAND', 'DONE', { runCommand: { commandLine: 'npm test', exitCode: 0 }, metadata: { completedAt: iso() } })
            a.steps.push(step('SYSTEM_MESSAGE', 'DONE'), step('ERROR_MESSAGE', 'DONE', { errorMessage: { error: { userErrorMessage: 'You have used up your quota.' } } }))
            a.idle = {}
          })
        }
      })
      assert.equal(last.type, 'turn.failed')
      assert.equal(last.error.message, 'You have used up your quota.')
      assert.deepEqual(answers, [])
    }),
    t.test('a reply in another form than asked for is asked for once more', async () => {
      const { a, last, answers } = await run(a => {
        a.onSend = n => {
          a.steps = [...a.steps, told(), says(n === 1 ? 'I reviewed it all, and it is fine.' : ANSWER)]
          a.idle = {}
        }
      })
      assert.equal(last.type, 'turn.completed')
      assert.equal(a.sends.length, 2)
      assert.match(a.sends[1].text, /not in the form/)
      assert.deepEqual(answers, [ANSWER])
    }),
    t.test('a word after the answer does not take its place', async () => {
      const { last, answers, a } = await run(a => {
        a.onSend = () => {
          a.steps = [told(), says(ANSWER), step('SYSTEM_MESSAGE', 'DONE'), says('The server has stopped; my answer stands.')]
          a.idle = {}
        }
      })
      assert.equal(last.type, 'turn.completed')
      assert.equal(a.sends.length, 1)
      assert.deepEqual(answers, [ANSWER])
    }),
    t.test('a file that was kept closed is not shown as one it read', async () => {
      const uri = 'file:///c%3A/other/.env'
      const { events } = await run(a => {
        a.onSend = () => {
          a.steps = [told(), says('', [{ name: 'read_file' }]), step('VIEW_FILE', 'ERROR', { viewFile: { absolutePathUri: uri }, error: { shortError: 'Permission denied for read_file' } }), step('VIEW_FILE', 'DONE', { viewFile: { absolutePathUri: uri.replace('.env', 'a.md') } }), says(ANSWER)]
          a.idle = {}
        }
      })
      const reads = events.filter(e => e.type === 'item.completed' && e.item.type === 'step').map(e => e.item)
      assert.deepEqual(reads.map(x => [x.text.split(/[\\/]/).at(-1), Boolean(x.file)]), [['.env (kept closed)', false], ['a.md', true]])
    }),
    t.test('an agent that cannot be read for a while is not told the task twice; one that lost it is', async () => {
      const slow = await run(a => {
        a.onSend = () => {
          a.steps = [...a.steps, told(), says(ANSWER)]
          a.idle = {}
        }
        a.onRead = () => Date.now() - a.sends[0].at > 10_000
      })
      assert.equal(slow.last.type, 'turn.completed')
      assert.equal(slow.a.sends.length, 1)
      const lost = await run(a => {
        a.onSend = n => {
          if (n === 1) return
          a.steps = [told(), says(ANSWER)]
          a.idle = {}
        }
      })
      assert.equal(lost.last.type, 'turn.completed')
      assert.equal(lost.a.sends.length, 2)
      assert.equal(lost.a.sends[0].text, lost.a.sends[1].text)
    }),
  ])
})
