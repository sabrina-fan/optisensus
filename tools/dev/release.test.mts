import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const releaseTool = fileURLToPath(new URL('./release.mts', import.meta.url))
const snapshotRoot = (root: string, id: string) => join(root, '.cache/releases/optisensus', id)

function workspace() {
  return mkdtempSync(join(tmpdir(), 'opti-release-'))
}

function write(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

function unlock(path: string) {
  if (!existsSync(path)) return
  chmodSync(path, 0o755)
  if (statSync(path).isDirectory()) {
    for (const name of readdirSync(path)) unlock(join(path, name))
  }
}

function activeRoots(root: string) {
  return {
    database: join(root, 'infrastructure/database/dist'),
    api: join(root, 'apps/api/dist'),
    web: join(root, 'apps/web/.next'),
  }
}

function artifactLayout(root: string, base: string) {
  const roots = activeRoots(root)
  const active = base === root
  return {
    active,
    databaseRoot: active ? roots.database : join(base, 'database'),
    databaseIndex: active ? join(roots.database, 'src/index.mjs') : join(base, 'database/src/index.mjs'),
    api: active ? join(roots.api, 'main.js') : join(base, 'api/main.js'),
    web: active ? join(roots.web, 'BUILD_ID') : join(base, 'web/BUILD_ID'),
  }
}

function writeReleaseMarkers(base: string, id: string) {
  for (const key of ['database', 'api', 'web']) {
    write(join(base, key, 'release.json'), JSON.stringify({ releaseId: id }))
  }
}

function writeArtifacts(root: string, base: string, id: string) {
  const layout = artifactLayout(root, base)
  write(layout.databaseIndex, `database-${id}`)
  for (const client of ['auth', 'business']) {
    write(join(layout.databaseRoot, `generated/${client}/client.js`), `database-${client}-${id}`)
  }
  write(layout.api, `api-${id}`)
  write(layout.web, `web-${id}`)
  if (!layout.active) writeReleaseMarkers(base, id)
}

function writeActive(root: string, id: string) {
  writeArtifacts(root, root, id)
  const roots = activeRoots(root)
  for (const key of ['database', 'api', 'web'] as const) {
    write(join(roots[key], 'release.json'), JSON.stringify({ releaseId: id }))
  }
}

function snapshot(root: string, id: string) {
  const base = snapshotRoot(root, id)
  write(
    join(base, 'manifest.json'),
    JSON.stringify({
      releaseId: id,
      createdAt: '2026-12-23T00:00:00.000Z',
      head: 'test',
      dirty: false,
      artifacts: ['database', 'api', 'web'],
    }),
  )
  writeArtifacts(root, base, id)
}

function legacySnapshot(root: string, id: string) {
  const base = snapshotRoot(root, id)
  write(
    join(base, 'manifest.json'),
    JSON.stringify({ releaseId: id, createdAt: '2026-12-23T00:00:00.000Z', head: 'test', dirty: false }),
  )
  write(join(base, 'api/main.js'), `api-${id}`)
  write(join(base, 'web/BUILD_ID'), `web-${id}`)
  for (const key of ['api', 'web']) {
    write(join(base, key, 'release.json'), JSON.stringify({ releaseId: id }))
  }
}

function activeContent(root: string) {
  const roots = activeRoots(root)
  return {
    database: readFileSync(join(roots.database, 'src/index.mjs'), 'utf8'),
    api: readFileSync(join(roots.api, 'main.js'), 'utf8'),
    web: readFileSync(join(roots.web, 'BUILD_ID'), 'utf8'),
  }
}

function expectActive(root: string, id: string) {
  expect(activeContent(root)).toEqual({
    database: `database-${id}`,
    api: `api-${id}`,
    web: `web-${id}`,
  })
}

function expectDatabaseAndApi(root: string, id: string) {
  const roots = activeRoots(root)
  expect(readFileSync(join(roots.database, 'src/index.mjs'), 'utf8')).toBe(`database-${id}`)
  expect(readFileSync(join(roots.api, 'main.js'), 'utf8')).toBe(`api-${id}`)
}

function expectSnapshot(root: string, id: string, tag = 'v2') {
  const base = snapshotRoot(root, id)
  expect(JSON.parse(readFileSync(join(base, 'manifest.json'), 'utf8'))).toMatchObject({
    releaseId: id,
    artifacts: ['database', 'api', 'web'],
  })
  expect(readFileSync(join(base, 'database/src/index.mjs'), 'utf8')).toBe(`database-${tag}`)
  expect(readFileSync(join(base, 'api/main.js'), 'utf8')).toBe(`api-${tag}`)
  expect(readFileSync(join(base, 'web/BUILD_ID'), 'utf8')).toBe(`web-${tag}`)
}

function run(root: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  return spawnSync(process.execPath, [releaseTool, ...args], {
    cwd: root,
    env,
    encoding: 'utf8',
    timeout: 15000,
  })
}

function fakePnpm(root: string, options: { failWeb?: boolean; failCopy?: boolean } = {}) {
  const bin = join(root, 'bin')
  const pnpm = join(bin, 'pnpm')
  const git = join(bin, 'git')
  write(
    pnpm,
    `#!/bin/sh
tag=$(cat build-tag 2>/dev/null || printf v2)
case "$*" in
  *@optisensus/database*)
    mkdir -p infrastructure/database/dist/src
    printf "database-%s" "$tag" > infrastructure/database/dist/src/index.mjs
    mkdir -p infrastructure/database/dist/generated/auth infrastructure/database/dist/generated/business
    printf "database-auth-%s" "$tag" > infrastructure/database/dist/generated/auth/client.js
    printf "database-business-%s" "$tag" > infrastructure/database/dist/generated/business/client.js
    ;;
  *@optisensus/api*) mkdir -p apps/api/dist && printf "api-%s" "$tag" > apps/api/dist/main.js ;;
  *@optisensus/web*)
    mkdir -p apps/web/.next
    if [ -f fail-web-build ]; then
      printf broken > apps/web/.next/BUILD_ID
      exit 1
    fi
    printf "web-%s" "$tag" > apps/web/.next/BUILD_ID
    if [ -f fail-copy ]; then
      printf secret > apps/web/.next/secret
      chmod 000 apps/web/.next/secret
    fi
    ;;
esac
exit 0
`,
  )
  write(
    git,
    `#!/bin/sh
if [ "$1" = "rev-parse" ]; then echo 0123456789abcdef0123456789abcdef01234567; fi
exit 0
`,
  )
  chmodSync(pnpm, 0o755)
  chmodSync(git, 0o755)
  if (options.failWeb) write(join(root, 'fail-web-build'), '1')
  if (options.failCopy) write(join(root, 'fail-copy'), '1')
  return { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` }
}

test('包含深度视频的发布包须自带光流脚本，缺件时保留当前版本', () => {
  const root = workspace()
  const api = join(root, '.cache/releases/optisensus/v2/api')
  try {
    writeActive(root, 'v1')
    snapshot(root, 'v2')
    write(join(api, 'depth-video-work.js'), 'worker')
    const failed = run(root, ['activate', 'v2'])
    expect(failed.status).not.toBe(0)
    expect(failed.stderr).toContain('缺少 api 构建产物')
    expectActive(root, 'v1')
    write(join(api, 'depth-flow.py'), 'worker code')
    expect(run(root, ['activate', 'v2']).status).toBe(0)
    expectActive(root, 'v2')
    expect(readFileSync(join(activeRoots(root).api, 'depth-flow.py'), 'utf8')).toBe('worker code')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('激活写入状态失败时回滚三端活动版本，修复后允许重试', () => {
  const root = workspace()
  const store = join(root, '.cache/releases/optisensus')
  try {
    writeActive(root, 'v1')
    snapshot(root, 'v2')
    write(join(store, 'state.json'), JSON.stringify({ active: 'v1' }))
    chmodSync(store, 0o555)
    const failed = run(root, ['activate', 'v2'])
    expect(failed.status).not.toBe(0)
    expect(failed.stderr).toContain('state.json')
    expectActive(root, 'v1')
    for (const directory of [
      join(root, 'infrastructure/database'),
      join(root, 'apps/api'),
      join(root, 'apps/web'),
    ]) {
      expect(readdirSync(directory).filter((name) => name.includes('.release-'))).toEqual([])
    }
    expect(JSON.parse(readFileSync(join(store, 'state.json'), 'utf8'))).toEqual({ active: 'v1' })
    chmodSync(store, 0o755)
    const retried = run(root, ['activate', 'v2'])
    expect(retried.status).toBe(0)
    expectActive(root, 'v2')
    expect(JSON.parse(readFileSync(join(store, 'state.json'), 'utf8'))).toEqual({
      active: 'v2',
      previous: 'v1',
    })
  } finally {
    unlock(root)
    rmSync(root, { recursive: true, force: true })
  }
})

test('激活回滚时 Web 恢复失败不阻断数据库和 API 恢复且保留旧备份', () => {
  const root = workspace()
  const store = join(root, '.cache/releases/optisensus')
  try {
    writeActive(root, 'v1')
    snapshot(root, 'v2')
    write(join(store, 'state.json'), JSON.stringify({ active: 'v1' }))
    write(join(store, 'v2/web/locked/child'), 'blocked')
    chmodSync(join(store, 'v2/web/locked'), 0o555)
    chmodSync(store, 0o555)
    const failed = run(root, ['activate', 'v2'])
    expect(failed.status).not.toBe(0)
    expectDatabaseAndApi(root, 'v1')
    expect(
      readdirSync(join(root, 'apps/web'))
        .filter((name) => name.startsWith('.next.release-backup-'))
        .map((name) => readFileSync(join(root, 'apps/web', name, 'BUILD_ID'), 'utf8')),
    ).toEqual(['web-v1'])
    expect(JSON.parse(readFileSync(join(store, 'state.json'), 'utf8'))).toEqual({ active: 'v1' })
  } finally {
    unlock(root)
    rmSync(root, { recursive: true, force: true })
  }
})

test('旧快照没有数据库清单时可激活与回退，并保持当前数据库产物', () => {
  const root = workspace()
  const store = join(root, '.cache/releases/optisensus')
  try {
    writeActive(root, 'v2')
    snapshot(root, 'v2')
    legacySnapshot(root, 'legacy-v1')
    write(join(store, 'state.json'), JSON.stringify({ active: 'v2' }))

    const activated = run(root, ['activate', 'legacy-v1'])
    expect(activated.status).toBe(0)
    expect(readFileSync(join(activeRoots(root).database, 'src/index.mjs'), 'utf8')).toBe('database-v2')
    expect(readFileSync(join(activeRoots(root).api, 'main.js'), 'utf8')).toBe('api-legacy-v1')
    expect(readFileSync(join(activeRoots(root).web, 'BUILD_ID'), 'utf8')).toBe('web-legacy-v1')
    expect(JSON.parse(readFileSync(join(store, 'state.json'), 'utf8'))).toEqual({
      active: 'legacy-v1',
      previous: 'v2',
    })

    const rolledBack = run(root, ['rollback'])
    expect(rolledBack.status).toBe(0)
    expectActive(root, 'v2')
    expect(JSON.parse(readFileSync(join(store, 'state.json'), 'utf8'))).toEqual({
      active: 'v2',
      previous: 'legacy-v1',
    })
  } finally {
    unlock(root)
    rmSync(root, { recursive: true, force: true })
  }
})

test('缺少 Prisma 生成物的数据库快照拒绝激活且不破坏活动版本', () => {
  const root = workspace()
  const store = join(root, '.cache/releases/optisensus')
  try {
    writeActive(root, 'v1')
    snapshot(root, 'v2')
    write(join(store, 'state.json'), JSON.stringify({ active: 'v1' }))
    rmSync(join(snapshotRoot(root, 'v2'), 'database/generated/auth/client.js'))

    const rejected = run(root, ['activate', 'v2'])
    expect(rejected.status).not.toBe(0)
    expect(rejected.stderr).toContain('database')
    expectActive(root, 'v1')
    expect(JSON.parse(readFileSync(join(store, 'state.json'), 'utf8'))).toEqual({ active: 'v1' })
    for (const directory of [
      join(root, 'infrastructure/database'),
      join(root, 'apps/api'),
      join(root, 'apps/web'),
    ]) {
      expect(readdirSync(directory).filter((name) => name.includes('.release-'))).toEqual([])
    }
  } finally {
    unlock(root)
    rmSync(root, { recursive: true, force: true })
  }
})

test('构建后恢复活动版本失败时仍恢复另一侧并保留已建快照', () => {
  const root = workspace()
  try {
    writeActive(root, 'v1')
    const env = fakePnpm(root)
    const pnpmPath = join(root, 'bin/pnpm')
    const script = readFileSync(pnpmPath, 'utf8').replace(
      'printf "web-%s" "$tag" > apps/web/.next/BUILD_ID',
      'mkdir -p apps/web/.next/locked\n    printf "web-%s" "$tag" > apps/web/.next/BUILD_ID\n    printf blocked > apps/web/.next/locked/child\n    chmod 555 apps/web/.next/locked',
    )
    writeFileSync(pnpmPath, script)
    const failed = run(root, ['build', 'base-001-restore'], env)
    expect(failed.status).not.toBe(0)
    expectDatabaseAndApi(root, 'v1')
    expectSnapshot(root, 'base-001-restore')
    expect(
      readdirSync(join(root, 'apps/web'))
        .filter((name) => name.startsWith('.next.release-build-'))
        .map((name) => readFileSync(join(root, 'apps/web', name, 'BUILD_ID'), 'utf8')),
    ).toEqual(['web-v1'])
  } finally {
    unlock(root)
    rmSync(root, { recursive: true, force: true })
  }
})

test.each([
  '{}',
  '[]',
  '{"active":null}',
  '{"active":123}',
  '{"active":true}',
  '{"active":["v1"]}',
  '{"active":"v1","previous":null}',
  '{"active":"v1","previous":123}',
])('拒绝类型损坏的发布状态 %s', (content) => {
  const root = workspace()
  const statePath = join(root, '.cache/releases/optisensus/state.json')
  try {
    write(statePath, content)
    const failed = run(root, ['status'])
    expect(failed.status).not.toBe(0)
    expect(failed.stderr).toContain('release.failed')
    write(statePath, '{"active":"v1"}')
    const valid = run(root, ['status'])
    expect(valid.status).toBe(0)
    expect(valid.stdout).toContain('"active": "v1"')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('构建复制阶段失败不留下半成品快照，同版本可重试', () => {
  const root = workspace()
  try {
    const env = fakePnpm(root, { failCopy: true })
    const failed = run(root, ['build', 'base-001-a'], env)
    expect(failed.status).not.toBe(0)
    const artifactRoot = snapshotRoot(root, 'base-001-a')
    expect(existsSync(artifactRoot), '失败构建不应留下半成品快照').toBe(false)
    rmSync(join(root, 'fail-copy'))
    const retried = run(root, ['build', 'base-001-a'], env)
    expect(retried.status).toBe(0)
    expectSnapshot(root, 'base-001-a')
  } finally {
    const secret = join(root, 'apps/web/.next/secret')
    if (existsSync(secret)) chmodSync(secret, 0o600)
    rmSync(root, { recursive: true, force: true })
  }
})

test('Web 构建命令失败不破坏当前活动版本，修复后同版本可重试', () => {
  const root = workspace()
  const artifactRoot = snapshotRoot(root, 'v2')
  try {
    writeActive(root, 'v1')
    const env = fakePnpm(root, { failWeb: true })
    const failed = run(root, ['build', 'v2'], env)
    expect(failed.status).not.toBe(0)
    expectActive(root, 'v1')
    expect(existsSync(artifactRoot), '失败构建不应发布快照').toBe(false)
    rmSync(join(root, 'fail-web-build'))
    const retried = run(root, ['build', 'v2'], env)
    expect(retried.status).toBe(0)
    expectActive(root, 'v1')
    expectSnapshot(root, 'v2')
  } finally {
    for (const directory of Object.values(activeRoots(root))) {
      if (existsSync(directory)) chmodSync(directory, 0o755)
    }
    rmSync(root, { recursive: true, force: true })
  }
})
