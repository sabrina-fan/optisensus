import { execFileSync } from 'node:child_process'
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { timing } from './health.mts'
import { run } from '../migration/contracts.mts'

const dir = '.cache/architecture'
mkdirSync(dir, { recursive: true })
const file = dir + '/performance.json'
type Stats = Record<string, ReturnType<typeof timing>>
const previous: Stats = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
const results: Stats = {}
const configured = [
  ['check', 300],
  ['architecture', 500],
  ['test', 1000],
  ['verify', 4000],
] as const
function measure(args: string[]) {
  const start = performance.now()
  execFileSync(process.execPath, args, {
    timeout: 150000,
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 16 * 1024 * 1024,
  })
  return Math.round(performance.now() - start)
}
function benchmark(name: string, args: string[], limit: number) {
  measure(args)
  const samples = Array.from({ length: 5 }, () => measure(args))
  const stats = timing(samples, limit, previous[name]?.median)
  console.log(
    name,
    stats.median,
    'ms',
    samples,
    stats.over ? '超出目标' : '达标',
    stats.regressed ? '性能回退' : '',
  )
  results[name] = stats
}
for (const [name, limit] of configured) benchmark(name, ['--run', name], limit)
const staged = run('git', ['diff', '--cached', '--name-only', '--no-renames', '-z']).split('\0')
if (staged.some((f) => /\.[mc]?[jt]sx?$|\.pyi?$/.test(f)))
  benchmark('staged', ['tools/dev/quality.mts', 'staged'], 500)
else console.log('无暂存源码，不计空跑')
writeFileSync(file, JSON.stringify(results, null, 2))
