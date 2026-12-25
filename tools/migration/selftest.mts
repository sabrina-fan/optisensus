import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { base } from './contracts.mts'
function start() {
  return promisify(execFile)(
    process.execPath,
    [
      resolve(base, '../dev/node-test.mts'),
      '--test-concurrency=3',
      '--test-timeout=20000',
      `${base}/contracts.test.mts`,
      `${base}/isolation.test.mts`,
      `${base}/layers.test.mts`,
    ],
    {
      timeout: 60000,
      killSignal: 'SIGKILL',
      maxBuffer: 16 * 1024 * 1024,
    },
  )
}
let pending: ReturnType<typeof start> | undefined
export function selftest() {
  return (pending ??= start())
}
