import { ownershipProbe } from './ownership-probe.mts'
import assert from 'node:assert/strict'
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'

// 只在本机临时实例里写入测试数据，避免复用开发库或远端 Docker 主机。
const context = process.platform === 'darwin' ? 'colima-optisensus' : 'default'
const endpoint = execFileSync(
  'docker',
  ['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}'],
  { encoding: 'utf8', timeout: 8000 },
).trim()
assert.match(endpoint, /^(unix|npipe):\/\//, '只允许本地 Docker 套接字')
const project = 'opti-test-' + randomUUID()
const env = { ...process.env, POSTGRES_PASSWORD: randomUUID() }
let active: ChildProcess | undefined
let interrupted: NodeJS.Signals | undefined
function interrupt(signal: NodeJS.Signals) {
  if (interrupted) return
  interrupted = signal
  process.exitCode = signal === 'SIGINT' ? 130 : 143
  const child = active
  if (child?.kill('SIGTERM')) {
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000).unref()
    child.once('close', () => clearTimeout(timer))
  }
}

async function compose(...args: string[]) {
  const cleanup = args[0] === 'down'
  if (interrupted && !cleanup) throw new Error(`收到 ${interrupted}，停止容器检查`)
  const child = spawn(
    'docker',
    [
      '--context',
      context,
      'compose',
      '--project-name',
      project,
      '-f',
      'tools/dev/compose.test.yaml',
      ...args,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'], env, timeout: cleanup ? 30000 : 120000, killSignal: 'SIGKILL' },
  )
  // 先等待当前命令退出，再清理本项目。中断信号不得杀掉清理命令。
  if (!cleanup) active = child
  let output = ''
  child.stdout.setEncoding('utf8').on('data', (data: string) => {
    output += data
  })
  try {
    const [code, signal] = await once(child, 'close')
    if (code !== 0) throw new Error(`docker compose ${args[0]} 失败，${signal ?? code}，项目 ${project}`)
    return output.trim()
  } finally {
    active = undefined
  }
}

process.on('SIGINT', interrupt)
process.on('SIGTERM', interrupt)
const failures: unknown[] = []
try {
  await compose('up', '--wait', '--wait-timeout', '60')
  const sql =
    'BEGIN; CREATE TEMP TABLE probe (v int); INSERT INTO probe VALUES (42); SELECT v FROM probe; ROLLBACK;'
  const rows = await compose(
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    'postgres',
    '-v',
    'ON_ERROR_STOP=1',
    '-Atq',
    '-c',
    sql,
    '-c',
    ownershipProbe(),
  )
  assert.deepEqual(rows.split(/\r?\n/), ['42', ...Array.from({ length: 6 }, () => '2')])
  console.log('PostgreSQL 三模块各自读写通过，30 次越权操作均被拒绝。')
  const queue = await compose(
    'exec',
    '-T',
    'redis',
    'sh',
    '-ec',
    'redis-cli -e RPUSH probe "$1" && redis-cli -e LPOP probe',
    'probe',
    project,
  )
  assert.deepEqual(queue.split(/\r?\n/), ['1', project])
} catch (error) {
  if (!interrupted) failures.push(error)
} finally {
  try {
    await compose('down', '--volumes', '--remove-orphans', '--timeout', '5')
  } catch (cleanupError) {
    failures.push(cleanupError)
  }
}
if (failures.length) throw new AggregateError(failures, `容器检查或清理失败，项目 ${project}`)
if (interrupted) console.error(`收到 ${interrupted}，容器检查中断。`)
else console.log('PostgreSQL 事务与 Redis 入队、出队验证通过。')
