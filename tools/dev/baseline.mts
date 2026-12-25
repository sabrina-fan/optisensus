import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  readFileSync,
  renameSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { run } from '../migration/contracts.mts'
import { coupling, compareGraphs, localEdges } from './metrics.mts'
import type { SourceModule } from '../migration/policy.mts'

type BaseBlob = {
  readonly id: string
  readonly file: string
  readonly kind: 'source' | 'manifest'
}

const ignoredBasePath = /(^|\/)(?:node_modules|references|dist|build|\.cache|\.env[^/]*)(\/|$)/i

function baseBlobs(base: string): BaseBlob[] {
  const roots = run('git', ['ls-tree', '--full-tree', '--name-only', '-z', base])
    .split('\0')
    .filter((x) => x && !ignoredBasePath.test(x))
  if (!roots.length) return []
  return run('git', ['ls-tree', '--full-tree', '-rz', base, '--', ...roots])
    .split('\0')
    .flatMap((entry) => {
      const match = /^100(?:644|755) blob ([a-f0-9]+)\t(.+)$/i.exec(entry)
      if (!match?.[1] || !match[2] || ignoredBasePath.test(match[2])) return []
      const isSource = /\.[mc]?[jt]sx?$/i.test(match[2])
      const isManifest = /(^|\/)package\.json$/i.test(match[2])
      if (!isSource && !isManifest) return []
      return [{ id: match[1], file: match[2], kind: isManifest ? 'manifest' : 'source' } as const]
    })
}

function writeBaseBlobs(dir: string, blobs: readonly BaseBlob[]): string[] {
  const blobsByPath = execFileSync('git', ['cat-file', '--batch'], {
    input: blobs.map((x) => x.id + '\n').join(''),
    timeout: 30000,
    maxBuffer: 64 * 1024 * 1024,
  })
  let cursor = 0
  for (const { id, file, kind } of blobs) {
    const end = blobsByPath.indexOf(10, cursor)
    const [hash, type, size] = blobsByPath.toString('ascii', cursor, end).split(' ')
    assert(hash === id && type === 'blob' && end >= cursor && Number.isSafeInteger(Number(size)))
    const path = resolve(dir, file)
    assert(!file.includes('\\') && !file.split('/').includes('..') && !file.startsWith('/'))
    mkdirSync(dirname(path), { recursive: true })
    cursor = end + 1 + Number(size)
    writeFileSync(path, blobsByPath.subarray(end + 1, cursor), { flag: 'wx' })
    cursor++
    if (kind === 'source') continue
  }
  return blobs.filter((blob) => blob.kind === 'source').map((blob) => blob.file)
}

function workspacePackage(dir: string, file: string) {
  if (file === 'package.json') return
  const parsed = JSON.parse(readFileSync(resolve(dir, file), 'utf8')) as { readonly name?: unknown }
  if (typeof parsed.name !== 'string' || !/^@optisensus\/[a-z0-9._-]+$/u.test(parsed.name)) return
  return { name: parsed.name, directory: dirname(file).replaceAll('\\', '/') }
}

export function linkWorkspacePackages(dir: string, manifests: readonly string[]): void {
  const packages = new Map<string, string>()
  for (const file of manifests) {
    const workspace = workspacePackage(dir, file)
    if (!workspace) continue
    assert(!packages.has(workspace.name), `基线工作区包重复 ${workspace.name}`)
    packages.set(workspace.name, workspace.directory)
  }
  for (const [name, packageDir] of packages) {
    const [scope, leaf] = name.split('/')
    assert(scope && leaf)
    const scopeDir = resolve(dir, 'node_modules', scope)
    mkdirSync(scopeDir, { recursive: true })
    const target = resolve(dir, packageDir)
    const windows = process.platform === 'win32'
    symlinkSync(
      windows ? target : relative(scopeDir, target),
      resolve(scopeDir, leaf),
      windows ? 'junction' : 'dir',
    )
  }
}

// 只恢复普通源文件。基准版本的脚本、配置和 Git 过滤器均不执行。
function materialize(base: string, dir: string) {
  assert.match(base, /^[a-f0-9]{40,64}$/)
  const blobs = baseBlobs(base)
  if (!blobs.length) return []
  const sources = writeBaseBlobs(dir, blobs)
  linkWorkspacePackages(
    dir,
    blobs.filter((blob) => blob.kind === 'manifest').map((blob) => blob.file),
  )
  return sources
}

function extract(base: string) {
  const dir = mkdtempSync(resolve('.cache', 'graph-'))
  try {
    const files = materialize(base, dir)
    if (!files.length) return { files, modules: [] }
    copyFileSync('tsconfig.json', resolve(dir, 'tsconfig.json'))
    const raw = execFileSync(
      process.execPath,
      [
        resolve('node_modules/dependency-cruiser/bin/dependency-cruiser.mjs'),
        '-c',
        resolve('tools/migration/boundary.cjs'),
        '-T',
        'json',
        ...files,
      ],
      { cwd: dir, encoding: 'utf8', timeout: 30000, maxBuffer: 32 * 1024 * 1024 },
    )
    const { modules } = JSON.parse(raw) as { modules: SourceModule[] }
    const scanned = new Set(modules.map((m) => m.source))
    assert(
      files.every((f) => scanned.has(f)),
      '基准依赖扫描不完整',
    )
    return { files, modules }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// 只缓存历史提交的对照图，工作区和暂存区仍逐次全量检查。
function baseline(base: string, root: string) {
  const hash = createHash('sha256').update(
    JSON.stringify([base, process.version, process.platform, process.arch]),
  )
  for (const input of [
    'tsconfig.json',
    'pnpm-lock.yaml',
    'package.json',
    'tools/migration/boundary.cjs',
    'tools/dev/baseline.mts',
  ]) {
    hash.update(readFileSync(input))
  }
  const key = hash.digest('hex')
  const path = resolve(root, '.cache', 'historical-graph.json')
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8')) as { key: string; digest: string; data: string }
    if (saved.key === key && createHash('sha256').update(saved.data).digest('hex') === saved.digest) {
      return JSON.parse(saved.data) as ReturnType<typeof extract>
    }
  } catch {
    /* 首次运行或缓存损坏，重新解析基准。 */
  }
  const graph = extract(base)
  const data = JSON.stringify(graph)
  const temporary = path + '.' + randomUUID()
  try {
    writeFileSync(
      temporary,
      JSON.stringify({ key, digest: createHash('sha256').update(data).digest('hex'), data }),
      { flag: 'wx' },
    )
    renameSync(temporary, path)
  } finally {
    rmSync(temporary, { force: true })
  }
  return graph
}

export function compareBaseline(base: string, ts: string[], graph: SourceModule[], root = process.cwd()) {
  const groups = coupling(ts, graph)
  const old = baseline(base, root)
  const before = localEdges(old.files, old.modules)
  const now = localEdges(ts, graph)
  return {
    directories: compareGraphs(coupling(old.files, old.modules), groups),
    added: [...now].filter((x) => !before.has(x)).sort(),
    removed: [...before].filter((x) => !now.has(x)).sort(),
  }
}
