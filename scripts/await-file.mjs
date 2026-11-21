// Waits until a file exists, or for at most a given time, then prints one JSON line.
//
// A hook may spend only 10 seconds of its own time, and waiting on a promise counts; a process the
// hook runs does not. So a call that waits for something another part of the mod settles (a side
// question's answer) runs this, and the mod writes the file when it settles.
//
//   node await-file.mjs <path> <ms>
import { existsSync } from 'node:fs'
import { print } from './lib.mjs'

const [path, ms = '60000'] = process.argv.slice(2)
const until = Date.now() + Math.max(0, Number(ms) || 0)
while (path && !existsSync(path) && Date.now() < until) await new Promise(done => setTimeout(done, 200))
print({ ok: true, found: Boolean(path && existsSync(path)) })
