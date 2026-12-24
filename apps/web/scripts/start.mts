import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { supervise } from './supervise.mts'

const require = createRequire(import.meta.url)
const nextBin = join(dirname(require.resolve('next/package.json')), 'dist', 'bin', 'next')
const host = process.env.OPTISENSUS_WEB_HOST?.trim() || '127.0.0.1'
const port = process.env.OPTISENSUS_WEB_PORT === undefined ? '3000' : process.env.OPTISENSUS_WEB_PORT
if (!/^\d+$/u.test(port) || Number(port) < 1 || Number(port) > 65535) {
  console.error(
    JSON.stringify({ event: 'web.start_failed', reason: 'OPTISENSUS_WEB_PORT 须为 1-65535 的整数' }),
  )
  process.exit(1)
}
const child = spawn(process.execPath, [nextBin, 'start', '-H', host, '-p', port], {
  stdio: 'inherit',
  env: process.env,
})
child.once('error', (error) => {
  console.error(JSON.stringify({ event: 'web.start_failed', reason: error.message }))
  process.exit(1)
})
supervise(child)
