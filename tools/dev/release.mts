import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, resolve } from 'node:path'

const root = process.cwd()
const store = resolve(root, '.cache/releases/optisensus')
const apiActive = resolve(root, 'apps/api/dist')
const webActive = resolve(root, 'apps/web/.next')
const statePath = resolve(store, 'state.json')
const pattern = /^[a-z0-9][a-z0-9._-]{0,63}$/

type Manifest = {
  releaseId: string
  createdAt: string
  head: string
  dirty: boolean
}

type State = {
  active: string
  previous?: string
}

type Swapped = { apiOld: boolean; apiNew: boolean; webOld: boolean; webNew: boolean }

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

function writeJson(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}-${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n')
    renameSync(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

function execute(
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<string> {
  return new Promise((done, fail) => {
    execFile(
      command,
      args,
      {
        cwd: options.cwd ?? root,
        env: options.env ?? process.env,
        timeout: 240000,
        maxBuffer: 32 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error) {
          fail(new Error(`命令失败 ${command} ${args.join(' ')}\n${stderr || error.message}`))
          return
        }
        done(stdout)
      },
    )
  })
}

function releaseRoot(id: string) {
  assert(pattern.test(id), `版本号格式无效 ${id}`)
  return resolve(store, id)
}

function apiSnapshot(id: string) {
  return resolve(releaseRoot(id), 'api')
}

function webSnapshot(id: string) {
  return resolve(releaseRoot(id), 'web')
}

function manifest(id: string): Manifest {
  const path = resolve(releaseRoot(id), 'manifest.json')
  assert(existsSync(path), `版本不存在 ${id}`)
  return readJson<Manifest>(path)
}

function readState(): State | undefined {
  if (!existsSync(statePath)) return undefined
  const value = readJson<unknown>(statePath)
  assert(typeof value === 'object' && value !== null && !Array.isArray(value), '发布状态损坏：格式无效')
  const record = value as Record<string, unknown>
  const active = record.active
  assert(typeof active === 'string' && pattern.test(active), '发布状态损坏：active 无效')
  const previous = record.previous
  assert(
    previous === undefined || (typeof previous === 'string' && pattern.test(previous)),
    '发布状态损坏：previous 无效',
  )
  return previous === undefined ? { active } : { active, previous }
}

function stageRelease(id: string, apiStage: string, webStage: string) {
  assert(existsSync(resolve(apiSnapshot(id), 'main.js')), `版本 ${id} 缺少 API 构建产物`)
  assert(existsSync(resolve(webSnapshot(id), 'BUILD_ID')), `版本 ${id} 缺少 Web 构建产物`)
  cpSync(apiSnapshot(id), apiStage, { recursive: true })
  cpSync(webSnapshot(id), webStage, { recursive: true })
}

function tryStep(errors: unknown[], step: () => void) {
  try {
    step()
    return true
  } catch (error) {
    errors.push(error)
    return false
  }
}

function restoreSide(errors: unknown[], active: string, backup: string, old: boolean, fresh: boolean) {
  const removed = !fresh || tryStep(errors, () => rmSync(active, { recursive: true, force: true }))
  if (old && removed) tryStep(errors, () => renameSync(backup, active))
}

function rollbackSwapped(
  swapped: Swapped,
  apiStage: string,
  webStage: string,
  apiBackup: string,
  webBackup: string,
) {
  const errors: unknown[] = []
  restoreSide(errors, apiActive, apiBackup, swapped.apiOld, swapped.apiNew)
  restoreSide(errors, webActive, webBackup, swapped.webOld, swapped.webNew)
  tryStep(errors, () => rmSync(apiStage, { recursive: true, force: true }))
  tryStep(errors, () => rmSync(webStage, { recursive: true, force: true }))
  return errors
}

function swapAndPersist(apiStage: string, webStage: string, token: string, next: State) {
  const apiBackup = `${apiActive}.release-backup-${token}`
  const webBackup = `${webActive}.release-backup-${token}`
  const swapped: Swapped = { apiOld: false, apiNew: false, webOld: false, webNew: false }
  try {
    if (existsSync(apiActive)) {
      renameSync(apiActive, apiBackup)
      swapped.apiOld = true
    }
    renameSync(apiStage, apiActive)
    swapped.apiNew = true
    if (existsSync(webActive)) {
      renameSync(webActive, webBackup)
      swapped.webOld = true
    }
    renameSync(webStage, webActive)
    swapped.webNew = true
    writeJson(statePath, next)
  } catch (error) {
    const rollbackErrors = rollbackSwapped(swapped, apiStage, webStage, apiBackup, webBackup)
    if (rollbackErrors.length) throw new AggregateError([error, ...rollbackErrors], '发布切换与回滚均失败')
    throw error
  }
  rmSync(apiBackup, { recursive: true, force: true })
  rmSync(webBackup, { recursive: true, force: true })
}

function placeActive(id: string, next: State) {
  const token = randomUUID()
  const apiStage = resolve(dirname(apiActive), `.release-stage-${token}`)
  const webStage = resolve(dirname(webActive), `.release-stage-${token}`)
  try {
    stageRelease(id, apiStage, webStage)
    swapAndPersist(apiStage, webStage, token, next)
  } catch (error) {
    rmSync(apiStage, { recursive: true, force: true })
    rmSync(webStage, { recursive: true, force: true })
    throw error
  }
}

function moveActiveToBackups(apiBackup: string, webBackup: string) {
  const moved = { api: false, web: false }
  try {
    if (existsSync(apiActive)) {
      renameSync(apiActive, apiBackup)
      moved.api = true
    }
    if (existsSync(webActive)) {
      renameSync(webActive, webBackup)
      moved.web = true
    }
  } catch (error) {
    if (moved.web) renameSync(webBackup, webActive)
    if (moved.api) renameSync(apiBackup, apiActive)
    throw error
  }
  return moved
}

function restoreActive(moved: { api: boolean; web: boolean }, apiBackup: string, webBackup: string) {
  const errors: unknown[] = []
  restoreSide(errors, apiActive, apiBackup, moved.api, true)
  restoreSide(errors, webActive, webBackup, moved.web, true)
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1) throw new AggregateError(errors, '恢复活动版本失败')
}

function writeSnapshot(id: string, target: string, record: Manifest) {
  const staging = resolve(store, `.staging-${id}-${randomUUID()}`)
  try {
    mkdirSync(staging, { recursive: true })
    cpSync(apiActive, resolve(staging, 'api'), { recursive: true })
    cpSync(webActive, resolve(staging, 'web'), { recursive: true })
    writeJson(resolve(staging, 'api/release.json'), { releaseId: id })
    writeJson(resolve(staging, 'web/release.json'), { releaseId: id })
    writeJson(resolve(staging, 'manifest.json'), record)
    renameSync(staging, target)
  } catch (error) {
    rmSync(staging, { recursive: true, force: true })
    throw error
  }
}

async function build(id: string) {
  const target = releaseRoot(id)
  assert(!existsSync(target), `版本已存在 ${id}`)
  const token = randomUUID()
  const apiBackup = `${apiActive}.release-build-${token}`
  const webBackup = `${webActive}.release-build-${token}`
  const moved = moveActiveToBackups(apiBackup, webBackup)
  const errors: unknown[] = []
  try {
    console.log('构建业务 API…')
    await execute('pnpm', ['--filter', '@optisensus/api', 'build'])
    console.log('构建 Web…')
    await execute('pnpm', ['--filter', '@optisensus/web', 'build'], {
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
    })
    assert(existsSync(resolve(apiActive, 'main.js')), '缺少 API 构建产物 apps/api/dist/main.js')
    assert(existsSync(resolve(webActive, 'BUILD_ID')), '缺少 Web 构建产物 apps/web/.next/BUILD_ID')
    const head = (await execute('git', ['rev-parse', 'HEAD'])).trim()
    const dirty = (await execute('git', ['status', '--porcelain'])).trim().length > 0
    const record: Manifest = { releaseId: id, createdAt: new Date().toISOString(), head, dirty }
    writeSnapshot(id, target, record)
    console.log(JSON.stringify({ event: 'release.built', ...record }))
  } catch (error) {
    errors.push(error)
  }
  try {
    restoreActive(moved, apiBackup, webBackup)
  } catch (error) {
    errors.push(error)
  }
  if (errors.length > 1) throw new AggregateError(errors, '构建与恢复活动版本均失败')
  if (errors.length) throw errors[0]
}

function activate(id: string) {
  manifest(id)
  const current = readState()
  const previous = current?.active && current.active !== id ? current.active : current?.previous
  const next: State = previous ? { active: id, previous } : { active: id }
  placeActive(id, next)
  console.log(JSON.stringify({ event: 'release.activated', ...next }))
}

function rollback() {
  const current = readState()
  assert(current?.previous, '没有可回退的上一版本')
  const target = current.previous
  manifest(target)
  const next: State = { active: target, previous: current.active }
  placeActive(target, next)
  console.log(JSON.stringify({ event: 'release.rolled_back', ...next }))
}

function status() {
  const current = readState()
  const releases = existsSync(store)
    ? readdirSync(store)
        .filter((name) => pattern.test(name) && existsSync(resolve(store, name, 'manifest.json')))
        .sort()
    : []
  console.log(JSON.stringify({ ...(current ?? { active: null }), store, releases }, null, 2))
}

const [command, id] = process.argv.slice(2)
try {
  if (command === 'build') {
    assert(id, '用法：release.mts build <版本号>')
    await build(id)
  } else if (command === 'activate') {
    assert(id, '用法：release.mts activate <版本号>')
    activate(id)
  } else if (command === 'rollback') {
    assert(!id, '用法：release.mts rollback')
    rollback()
  } else if (command === 'status') {
    status()
  } else {
    console.error('用法：release.mts <build|activate|rollback|status> [版本号]')
    process.exitCode = 2
  }
} catch (error) {
  console.error(
    JSON.stringify({
      event: 'release.failed',
      message: error instanceof Error ? error.message : String(error),
    }),
  )
  process.exitCode = 1
}
