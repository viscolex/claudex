// Finding the Codex CLI inside the Codex app, whose layout has changed on a Mac: it was Codex.app with the
// CLI beside its resources; it is now ChatGPT.app with the CLI in codex-cli/bin.
// Run with Node (node --test tests/codex-app.test.mjs): the mod's own test runner loads no Node modules.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
import { cliIn, macCodexApps, windows, withFolder } from '../scripts/lib.mjs'

/** An app's resources folder holding these files, each given as its path's parts. */
function resources(...files) {
  const dir = mkdtempSync(join(tmpdir(), 'claudex-app-'))
  for (const parts of files) {
    mkdirSync(join(dir, ...parts.slice(0, -1)), { recursive: true })
    writeFileSync(join(dir, ...parts), '')
  }
  return dir
}

test('the Mac app as ChatGPT.app: the CLI is found in codex-cli/bin, not the helper beside it', { skip: windows }, () => {
  const dir = resources(['app.asar'], ['codex-cli', 'bin', 'codex'], ['codex-cli', 'bin', 'codex-code-mode-host'], ['codex-cli', 'CodexCLI.app', 'Contents', 'MacOS', 'codex'])
  try {
    assert.equal(cliIn(dir), join(dir, 'codex-cli', 'bin', 'codex'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the Mac app as Codex.app: the CLI beside the resources, or in bin, is still found', { skip: windows }, () => {
  const beside = resources(['app.asar'], ['codex'])
  const inBin = resources(['app.asar'], ['bin', 'codex'])
  try {
    assert.equal(cliIn(beside), join(beside, 'codex'))
    assert.equal(cliIn(inBin), join(inBin, 'bin', 'codex'))
  } finally {
    rmSync(beside, { recursive: true, force: true })
    rmSync(inBin, { recursive: true, force: true })
  }
})

test('an app with no Codex CLI inside (the older ChatGPT chat app has the same name) is not the Codex app', () => {
  const dir = resources(['app.asar'], ['codex-resources', 'voice', 'manifest.json'])
  try {
    assert.equal(cliIn(dir), undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('on a Mac both names are tried, in /Applications then the home folder, the app of today (ChatGPT.app) first', { skip: windows }, () => {
  assert.deepEqual(macCodexApps('/Users/tester'), [
    '/Applications/ChatGPT.app/Contents/Resources',
    '/Users/tester/Applications/ChatGPT.app/Contents/Resources',
    '/Applications/Codex.app/Contents/Resources',
    '/Users/tester/Applications/Codex.app/Contents/Resources',
  ])
})

test('what the helpers start finds Node: its folder is on their PATH, last and once', () => {
  const nvm = '/Users/tester/.nvm/versions/node/v22.1.0/bin'
  assert.equal(withFolder('/usr/bin:/bin', nvm, ':'), `/usr/bin:/bin:${nvm}`)
  assert.equal(withFolder(`${nvm}:/usr/bin`, nvm, ':'), `${nvm}:/usr/bin`)
  assert.equal(withFolder(undefined, nvm, ':'), nvm)
})
