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
import { dirname, relative, resolve, sep } from 'node:path'
import { hasPythonWorkers } from './api-python-workers.mts'

const root = process.cwd()
const store = resolve(root, '.cache/releases/optisensus')
const databaseActive = resolve(root, 'infrastructure/database/dist')
const apiActive = resolve(root, 'apps/api/dist')
const webActive = resolve(root, 'apps/web/.next')
const statePath = resolve(store, 'state.json')
const pattern = /^[a-z0-9][a-z0-9._-]{0,63}$/
const legacyArtifactKeys: readonly ArtifactKey[] = ['api', 'web']

type ArtifactKey = 'database' | 'api' | 'web'

type Artifact = {
  readonly key: ArtifactKey
  readonly active: string
  readonly validate: (directory: string) => boolean
}

const artifacts: readonly Artifact[] = [
  {
    key: 'database',
    active: databaseActive,
    validate: (directory) =>
      ['src/index.mjs', 'generated/auth/client.js', 'generated/business/client.js'].every((file) =>
        existsSync(resolve(directory, file)),
      ),
  },
  {
    key: 'api',
    active: apiActive,
    validate: (directory) => existsSync(resolve(directory, 'main.js')) && hasPythonWorkers(directory),
  },
  {
    key: 'web',
    active: webActive,
    validate: (directory) => existsSync(resolve(directory, 'BUILD_ID')),
  },
]

type Manifest = {
  releaseId: string
  createdAt: string
  head: string
  dirty: boolean
  artifacts?: ArtifactKey[]
}

type State = {
  active: string
  previous?: string
}

type ArtifactState = Record<ArtifactKey, { old: boolean; new: boolean }>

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

function snapshotDirectory(id: string, key: ArtifactKey) {
  return resolve(releaseRoot(id), key)
}

function artifactPaths(token: string, label: string, selected: readonly Artifact[] = artifacts) {
  return Object.fromEntries(
    selected.map((artifact) => [artifact.key, `${artifact.active}.${label}-${token}`]),
  ) as Record<ArtifactKey, string>
}

function stagePaths(token: string, selected: readonly Artifact[] = artifacts) {
  return Object.fromEntries(
    selected.map((artifact) => [artifact.key, resolve(dirname(artifact.active), `.release-stage-${token}`)]),
  ) as Record<ArtifactKey, string>
}

function manifest(id: string): Manifest {
  const path = resolve(releaseRoot(id), 'manifest.json')
  assert(existsSync(path), `版本不存在 ${id}`)
  return readJson<Manifest>(path)
}

function releaseArtifacts(id: string, record = manifest(id)): readonly Artifact[] {
  const declared = record.artifacts
  const keys = declared === undefined ? legacyArtifactKeys : declared
  assert(Array.isArray(keys) && keys.length > 0, `版本 ${id} 的产物清单无效`)
  assert(new Set(keys).size === keys.length, `版本 ${id} 的产物清单包含重复项`)
  for (const key of keys) {
    assert(
      artifacts.some((artifact) => artifact.key === key),
      `版本 ${id} 包含未知产物 ${String(key)}`,
    )
  }
  return artifacts.filter((artifact) => keys.includes(artifact.key))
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

function stageRelease(id: string, selected: readonly Artifact[], stages: Record<ArtifactKey, string>) {
  for (const artifact of selected) {
    const snapshot = snapshotDirectory(id, artifact.key)
    assert(artifact.validate(snapshot), `版本 ${id} 缺少 ${artifact.key} 构建产物`)
    cpSync(snapshot, stages[artifact.key], { recursive: true })
  }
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

function emptyState(): ArtifactState {
  return {
    database: { old: false, new: false },
    api: { old: false, new: false },
    web: { old: false, new: false },
  }
}

function rollbackSwapped(
  selected: readonly Artifact[],
  swapped: ArtifactState,
  stages: Record<ArtifactKey, string>,
  backups: Record<ArtifactKey, string>,
) {
  const errors: unknown[] = []
  for (const artifact of selected) {
    const state = swapped[artifact.key]
    const restored =
      !state.new || tryStep(errors, () => rmSync(artifact.active, { recursive: true, force: true }))
    if (state.old && restored) {
      tryStep(errors, () => renameSync(backups[artifact.key], artifact.active))
    }
    tryStep(errors, () => rmSync(stages[artifact.key], { recursive: true, force: true }))
  }
  return errors
}

function swapAndPersist(
  selected: readonly Artifact[],
  stages: Record<ArtifactKey, string>,
  token: string,
  next: State,
) {
  const backups = artifactPaths(token, 'release-backup', selected)
  const swapped = emptyState()
  try {
    for (const artifact of selected) {
      if (existsSync(artifact.active)) {
        renameSync(artifact.active, backups[artifact.key])
        swapped[artifact.key].old = true
      }
      renameSync(stages[artifact.key], artifact.active)
      swapped[artifact.key].new = true
    }
    writeJson(statePath, next)
  } catch (error) {
    const rollbackErrors = rollbackSwapped(selected, swapped, stages, backups)
    if (rollbackErrors.length) throw new AggregateError([error, ...rollbackErrors], '发布切换与回滚均失败')
    throw error
  }
  for (const artifact of selected) rmSync(backups[artifact.key], { recursive: true, force: true })
}

function placeActive(id: string, next: State) {
  const selected = releaseArtifacts(id)
  const token = randomUUID()
  const stages = stagePaths(token, selected)
  try {
    stageRelease(id, selected, stages)
    swapAndPersist(selected, stages, token, next)
  } catch (error) {
    for (const stage of Object.values(stages)) rmSync(stage, { recursive: true, force: true })
    throw error
  }
}

function moveActiveToBackups(
  selected: readonly Artifact[],
  backups: Record<ArtifactKey, string>,
): Record<ArtifactKey, boolean> {
  const moved: Record<ArtifactKey, boolean> = { database: false, api: false, web: false }
  const movedOrder: ArtifactKey[] = []
  try {
    for (const artifact of selected) {
      if (!existsSync(artifact.active)) continue
      renameSync(artifact.active, backups[artifact.key])
      moved[artifact.key] = true
      movedOrder.push(artifact.key)
    }
  } catch (error) {
    for (const key of movedOrder.reverse()) {
      const active = artifacts.find((artifact) => artifact.key === key)?.active
      if (active) renameSync(backups[key], active)
    }
    throw error
  }
  return moved
}

function restoreActive(
  selected: readonly Artifact[],
  moved: Record<ArtifactKey, boolean>,
  backups: Record<ArtifactKey, string>,
) {
  const errors: unknown[] = []
  for (const artifact of selected) {
    const removed = tryStep(errors, () => rmSync(artifact.active, { recursive: true, force: true }))
    if (moved[artifact.key] && removed) {
      tryStep(errors, () => renameSync(backups[artifact.key], artifact.active))
    }
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1) throw new AggregateError(errors, '恢复活动版本失败')
}

function writeSnapshot(id: string, target: string, record: Manifest) {
  const staging = resolve(store, `.staging-${id}-${randomUUID()}`)
  try {
    mkdirSync(staging, { recursive: true })
    for (const artifact of artifacts) {
      cpSync(artifact.active, resolve(staging, artifact.key), { recursive: true })
      writeJson(resolve(staging, artifact.key, 'release.json'), { releaseId: id })
    }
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
  const backups = artifactPaths(token, 'release-build')
  const moved = moveActiveToBackups(artifacts, backups)
  const errors: unknown[] = []
  try {
    console.log('构建数据库包…')
    await execute('pnpm', ['--filter', '@optisensus/database', 'build'])
    console.log('构建业务 API…')
    await execute('pnpm', ['--filter', '@optisensus/api', 'build'])
    console.log('构建 Web…')
    await execute('pnpm', ['--filter', '@optisensus/web', 'build'], {
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
    })
    for (const artifact of artifacts) {
      assert(artifact.validate(artifact.active), `缺少 ${artifact.key} 构建产物`)
    }
    const head = (await execute('git', ['rev-parse', 'HEAD'])).trim()
    // 旧产物暂存在未忽略的相邻目录。只排除这次实际移走的目录，其他变更仍须标记。
    const excluded = artifacts
      .filter(({ key }) => moved[key])
      .map(({ key }) => `:(exclude,literal)${relative(root, backups[key]).split(sep).join('/')}`)
    const dirty = (await execute('git', ['status', '--porcelain', '--', '.', ...excluded])).trim().length > 0
    const record: Manifest = {
      releaseId: id,
      createdAt: new Date().toISOString(),
      head,
      dirty,
      artifacts: artifacts.map((artifact) => artifact.key),
    }
    writeSnapshot(id, target, record)
    console.log(JSON.stringify({ event: 'release.built', ...record }))
  } catch (error) {
    errors.push(error)
  }
  try {
    restoreActive(artifacts, moved, backups)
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
