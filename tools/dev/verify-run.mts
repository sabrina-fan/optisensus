import { DatabaseSync } from 'node:sqlite'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { run, gate, type Row } from '../migration/contracts.mts'
import { codes, plan, type Plan } from './verify-plan.mts'
import { root, changes, digest, inputs, jsonFile } from './verify-map.mts'

type Status = keyof typeof codes
const hints: Record<Status, string> = {
  passed: '核对实际覆盖范围',
  failed: '查看日志，补最小失败用例后修复并复验',
  usage: '查看 pnpm verify --help',
  dependency: '检查锁文件与工具安装',
  environment: '运行 pnpm run doctor 并检查测试环境',
  blocked: '核对待定项、未接入适配器与缺失样例，不覆盖预期',
  timeout: '检查超时步骤和残留进程',
  stale: '检查输入变化，重新验证',
  busy: '等待同工作树当前检查结束',
}
function git(...args: string[]) {
  try {
    return run('git', args).trim()
  } catch {
    return null
  }
}
function persist(path: string, data: unknown) {
  const tmp = path + '.' + randomUUID()
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 })
  renameSync(tmp, path)
}
export function record(id: string) {
  const path = root + '/' + id + '/summary.json'
  if (!/^[a-f0-9]{32}$/.test(id) || !existsSync(path)) throw Error('找不到运行记录')
  return jsonFile(path) as {
    id: string
    name: string
    value: string
    status: Status
    attempt: number
    started: string
    ms: number
  }
}
export function history() {
  if (!existsSync(root)) return []
  return readdirSync(root)
    .filter((id) => /^[a-f0-9]{32}$/.test(id) && existsSync(root + '/' + id + '/summary.json'))
    .map((id) => record(id))
    .sort((a, b) => b.started.localeCompare(a.started))
    .slice(0, 20)
    .map(({ id, name, value, status, ms, started }) => ({ id, name, value, status, ms, started }))
}
export function replay(id: string) {
  const prior = record(id)
  const p = plan([prior.name, prior.value].filter(Boolean))
  if (!p.argv.length || prior.id !== id) throw Error('原命令无效')
  return { p, prior }
}
function statusFor(name: string, log: string): Status {
  if (
    /ENOENT|MODULE_NOT_FOUND|Cannot find package|command not found|缺少本地工具|需要本机 pstack|not installed|Executable doesn't exist/i.test(
      log,
    )
  )
    return 'dependency'
  if (
    name === 'doctor' ||
    /ECONNREFUSED|EACCES|ENOTFOUND|Cannot connect to the Docker daemon|环境异常/.test(log)
  )
    return 'environment'
  return 'failed'
}
function scrub(log: string) {
  return log
    .replace(
      /(authorization[:=]\s*(?:bearer\s+)?|(?:password|token|secret|api[_-]?key)[=:]\s*)[^\s,]+/gi,
      '$1[redacted]',
    )
    .replace(/(https?:\/\/[^?\s]+)\?[^\s]+/g, '$1?[redacted]')
}
async function execute(p: Plan, id: string, lock: string) {
  const timeout = p.name === 'performance' ? 600000 : ['affected', 'full'].includes(p.name) ? 480000 : 300000
  const child = spawn(process.execPath, p.argv, {
    env: { ...process.env, OPTISENSUS_RUN_ID: id },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  })
  if (child.pid) publish(lock, process.pid + ' ' + child.pid)
  const chunks: Buffer[] = []
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => chunks.push(chunk))
  let expired = false
  const timer = setTimeout(() => {
    expired = true
    if (child.pid && process.platform !== 'win32') {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
    } else child.kill('SIGKILL')
  }, timeout)
  try {
    const [exit] = await once(child, 'close')
    const log = scrub(Buffer.concat(chunks).toString())
    const status: Status = expired ? 'timeout' : exit === 0 ? 'passed' : statusFor(p.name, log)
    return { log, status, exit: exit as number | null }
  } finally {
    clearTimeout(timer)
  }
}
const outputs: Record<string, string[]> = {
  architecture: ['architecture/report.json', 'architecture/index.html'],
  performance: ['architecture/performance.json'],
  formal: [
    'formal/report/passed.json',
    'formal/report/frame/chart.svg',
    'formal/report/frame/report.md',
    'formal/report/gate/report.md',
    'formal/report/negative/report.md',
    'formal/report/z3.txt',
  ],
}
const migration = [
  'migration/results.json',
  'migration/plan.json',
  'migration/report.png',
  'migration/player.png',
  'migration/partial.png',
  'migration/index.html',
]
function artifacts(name: string) {
  if (name === 'full') return [...migration, ...outputs.architecture!]
  if (['feature', 'workspace'].includes(name)) return migration
  return outputs[name] ?? []
}
function archive(dir: string, files: string[], start: number) {
  const saved: string[] = []
  for (const path of files) {
    const src = '.cache/' + path
    if (!existsSync(src) || statSync(src).mtimeMs < start - 2) continue
    const dest = dir + '/' + path
    mkdirSync(dest.slice(0, dest.lastIndexOf('/')), { recursive: true })
    copyFileSync(src, dest)
    saved.push(path)
  }
  return saved
}
function selectedView(p: Plan, dir: string, start: number, files: string[]) {
  if (p.name !== 'architecture' || !p.value) return
  const saved = archive(dir, ['architecture/view.json'], start)
  if (!saved.length) return
  files.push(...saved)
  return jsonFile(dir + '/architecture/view.json')
}
function strict(rows: Row[], ids: string[]) {
  const selected = rows.filter((r) => ids.includes(r.id))
  if (selected.length !== ids.length) throw Error('验收结果缺少编号')
  try {
    gate(selected)
    return []
  } catch {
    return selected.filter((r) => r.state !== 'matched').map(({ id, state }) => ({ id, state }))
  }
}
function assess(p: Plan, id: string, initial: Status, before: ReturnType<typeof inputs> | undefined) {
  const path = root + '/' + id + '/migration/results.json'
  const empty = { status: initial, blocked: [] }
  if (!before) return empty
  rmSync(root + '/latest.json', { force: true })
  if (initial !== 'passed') return empty
  if (!existsSync(path)) return { ...empty, status: 'stale' as const }
  const result = jsonFile(path) as { runId: string; rows: Row[] }
  if (result.runId !== id || changes(before, inputs()).length) return { ...empty, status: 'stale' as const }
  const receipt = { id, inputs: before, hash: digest(path) }
  persist(root + '/' + id + '/inputs.json', receipt)
  persist(root + '/latest.json', receipt)
  const blocked = p.selection.length ? strict(result.rows, p.selection) : []
  const status: Status = blocked.length ? 'blocked' : 'passed'
  return {
    status,
    blocked,
    matched: result.rows.filter((r) => r.state === 'matched').length,
    total: result.rows.length,
  }
}
function reproduce(command: string, blocked: { id: string }[], log: string) {
  if (blocked.length) return 'pnpm verify feature ' + blocked[0]!.id
  const step = log.match(
    /(?:AssertionError.*: |^)(test:contract|test:media|test:python|test:registry|contract:breaking|public:check|knip|doctor|python:sync|python:deps|python:types) 失败/m,
  )
  if (step) return 'pnpm run ' + step[1]
  if (log.includes('工作区检查未通过')) return 'pnpm verify quick'
  return command
}
function diagnostic(status: Status, log: string) {
  if (status === 'passed' || status === 'blocked') return ''
  return log.slice(-1800)
}
function versionInfo() {
  const branch = git('branch', '--show-current')
  const dirty = git('status', '--porcelain', '-uno')
  return { branch, trackedDirty: dirty === null ? null : !!dirty }
}
function inactive(pid: number) {
  if (!Number.isSafeInteger(pid) || Math.abs(pid) > 2147483647) return false
  try {
    process.kill(pid, 0)
    return false
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH'
  }
}
// 本机 CLI 用系统文件锁串行化同组验证。进程退出即释放，不依赖可残留的目录锁。
function acquire(lock: string) {
  const db = new DatabaseSync(lock + '.guard')
  const busy = new Error('检查占用 ' + lock)
  try {
    db.exec('BEGIN IMMEDIATE')
    if (existsSync(lock) && !abandoned(readFileSync(lock, 'utf8'))) throw busy
    publish(lock, String(process.pid))
    return db
  } catch (error) {
    db.close()
    if ((error as { errcode?: number }).errcode === 5) throw busy
    throw error
  }
}
function abandoned(value: string) {
  if (!/^[1-9]\d*( [1-9]\d*)?$/.test(value)) return false
  const [parent, worker] = value.split(' ').map(Number)
  if (!inactive(parent!)) return false
  return !worker || (inactive(worker) && (process.platform === 'win32' || inactive(-worker)))
}
function publish(lock: string, value: string) {
  const temp = lock + '.' + randomUUID()
  try {
    writeFileSync(temp, value, { flag: 'wx' })
    renameSync(temp, lock)
  } finally {
    rmSync(temp, { force: true })
  }
}
export async function verify(p: Plan, prior?: ReturnType<typeof record>) {
  const group = ['feature', 'workspace', 'full'].includes(p.name) ? 'migration' : p.name
  const lock = root + '/' + group + '.lock'
  mkdirSync(root, { recursive: true })
  const db = acquire(lock)
  try {
    return await perform(p, lock, prior)
  } finally {
    try {
      if (existsSync(lock) && readFileSync(lock, 'utf8').split(' ')[0] === String(process.pid))
        rmSync(lock, { force: true })
    } finally {
      db.close()
    }
  }
}
async function perform(p: Plan, lock: string, prior?: ReturnType<typeof record>) {
  const start = Date.now()
  const id = randomUUID().replaceAll('-', '')
  const dir = root + '/' + id
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const before = ['full', 'feature', 'workspace'].includes(p.name) ? inputs() : undefined
  const version = versionInfo()
  const revision = git('rev-parse', 'HEAD')

  const r = await execute(p, id, lock)

  writeFileSync(dir + '/run.log', r.log, { mode: 0o600 })
  const files = archive(dir, artifacts(p.name), start)
  const view = selectedView(p, dir, start, files)
  const result = assess(p, id, r.status, before)
  if (existsSync(dir + '/inputs.json')) files.push('inputs.json')
  const { status, blocked } = result
  const attempt = (prior?.attempt ?? 0) + 1
  const command = ['pnpm verify', p.name, p.value].filter(Boolean).join(' ')
  const summary = {
    ...result,
    view,
    id,
    name: p.name,
    value: p.value,
    revision,
    ...version,
    started: new Date(start).toISOString(),
    ms: Date.now() - start,
    exit: codes[status],
    childExit: r.exit,
    attempt,
    previous: prior?.id,
    previousStatus: prior?.status,
    command,
    dir,
    files: ['run.log', ...files],
    reproduce: reproduce(command, blocked, r.log),
    replay: 'pnpm verify replay ' + id,
    stop: status !== 'failed' || attempt >= 3,
    next: hints[status],
    diagnostic: diagnostic(status, r.log),
  }
  persist(dir + '/summary.json', summary)
  return { summary, log: r.log }
}
