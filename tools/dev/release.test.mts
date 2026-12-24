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
const webBuildPnpmScript = `#!/bin/sh
tag=$(cat build-tag)
case "$*" in
  *@optisensus/api*) mkdir -p apps/api/dist && printf "api-%s" "$tag" > apps/api/dist/main.js ;;
  *@optisensus/web*)
    mkdir -p apps/web/.next
    if [ -f fail-web-build ]; then
      printf broken > apps/web/.next/BUILD_ID
      exit 1
    fi
    printf "web-%s" "$tag" > apps/web/.next/BUILD_ID
    ;;
esac
exit 0
`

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

function snapshot(root: string, id: string) {
  const base = join(root, '.cache/releases/optisensus', id)
  write(
    join(base, 'manifest.json'),
    JSON.stringify({ releaseId: id, createdAt: '2026-12-23T00:00:00.000Z', head: 'test', dirty: false }),
  )
  write(join(base, 'api/main.js'), `api-${id}`)
  write(join(base, 'api/release.json'), JSON.stringify({ releaseId: id }))
  write(join(base, 'web/BUILD_ID'), `web-${id}`)
  write(join(base, 'web/release.json'), JSON.stringify({ releaseId: id }))
}

function run(root: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  return spawnSync(process.execPath, [releaseTool, ...args], {
    cwd: root,
    env,
    encoding: 'utf8',
    timeout: 15000,
  })
}

test('激活写入状态失败时回滚两端活动版本，修复后允许重试', () => {
  const root = workspace()
  const store = join(root, '.cache/releases/optisensus')
  const apiActive = join(root, 'apps/api/dist')
  const webActive = join(root, 'apps/web/.next')
  try {
    write(join(apiActive, 'main.js'), 'api-v1')
    write(join(apiActive, 'release.json'), JSON.stringify({ releaseId: 'v1' }))
    write(join(webActive, 'BUILD_ID'), 'web-v1')
    write(join(webActive, 'release.json'), JSON.stringify({ releaseId: 'v1' }))
    write(join(store, 'state.json'), JSON.stringify({ active: 'v1' }))
    snapshot(root, 'v2')
    chmodSync(store, 0o555)
    const failed = run(root, ['activate', 'v2'])
    expect(failed.status).not.toBe(0)
    expect(failed.stderr).toContain('state.json')
    expect(readFileSync(join(apiActive, 'main.js'), 'utf8')).toBe('api-v1')
    expect(readFileSync(join(webActive, 'BUILD_ID'), 'utf8')).toBe('web-v1')
    expect(readdirSync(join(root, 'apps/api')).filter((name) => name.includes('.release-'))).toEqual([])
    expect(readdirSync(join(root, 'apps/web')).filter((name) => name.includes('.release-'))).toEqual([])
    expect(JSON.parse(readFileSync(join(store, 'state.json'), 'utf8'))).toEqual({ active: 'v1' })
    expect(run(root, ['status']).stdout).not.toContain('"active": "v2"')
    chmodSync(store, 0o755)
    const retried = run(root, ['activate', 'v2'])
    expect(retried.status).toBe(0)
    expect(readFileSync(join(apiActive, 'main.js'), 'utf8')).toBe('api-v2')
    expect(readFileSync(join(webActive, 'BUILD_ID'), 'utf8')).toBe('web-v2')
    expect(JSON.parse(readFileSync(join(store, 'state.json'), 'utf8'))).toEqual({
      active: 'v2',
      previous: 'v1',
    })
  } finally {
    unlock(root)
    rmSync(root, { recursive: true, force: true })
  }
})

test('激活回滚时 Web 恢复失败不阻断 API 恢复且保留旧备份', () => {
  const root = workspace()
  const store = join(root, '.cache/releases/optisensus')
  const apiActive = join(root, 'apps/api/dist')
  const webActive = join(root, 'apps/web/.next')
  try {
    write(join(apiActive, 'main.js'), 'api-v1')
    write(join(apiActive, 'release.json'), JSON.stringify({ releaseId: 'v1' }))
    write(join(webActive, 'BUILD_ID'), 'web-v1')
    write(join(webActive, 'release.json'), JSON.stringify({ releaseId: 'v1' }))
    write(join(store, 'state.json'), JSON.stringify({ active: 'v1' }))
    snapshot(root, 'v2')
    write(join(store, 'v2/web/locked/child'), 'blocked')
    chmodSync(join(store, 'v2/web/locked'), 0o555)
    chmodSync(store, 0o555)
    const failed = run(root, ['activate', 'v2'])
    expect(failed.status).not.toBe(0)
    expect(readFileSync(join(apiActive, 'main.js'), 'utf8')).toBe('api-v1')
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

test('构建后恢复活动版本失败时仍恢复另一侧并保留已建快照', () => {
  const root = workspace()
  const bin = join(root, 'bin')
  const pnpm = join(bin, 'pnpm')
  const git = join(bin, 'git')
  const apiActive = join(root, 'apps/api/dist')
  const webActive = join(root, 'apps/web/.next')
  const snapshotRoot = join(root, '.cache/releases/optisensus/base-001-restore')
  try {
    write(join(apiActive, 'main.js'), 'api-v1')
    write(join(apiActive, 'release.json'), JSON.stringify({ releaseId: 'v1' }))
    write(join(webActive, 'BUILD_ID'), 'web-v1')
    write(join(webActive, 'release.json'), JSON.stringify({ releaseId: 'v1' }))
    write(
      pnpm,
      `#!/bin/sh
case "$*" in
  *@optisensus/api*) mkdir -p apps/api/dist && printf api-v2 > apps/api/dist/main.js ;;
  *@optisensus/web*)
    mkdir -p apps/web/.next/locked
    printf web-v2 > apps/web/.next/BUILD_ID
    printf blocked > apps/web/.next/locked/child
    chmod 555 apps/web/.next/locked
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
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` }
    const failed = run(root, ['build', 'base-001-restore'], env)
    expect(failed.status).not.toBe(0)
    expect(readFileSync(join(apiActive, 'main.js'), 'utf8')).toBe('api-v1')
    expect(JSON.parse(readFileSync(join(snapshotRoot, 'manifest.json'), 'utf8'))).toMatchObject({
      releaseId: 'base-001-restore',
    })
    expect(readFileSync(join(snapshotRoot, 'api/main.js'), 'utf8')).toBe('api-v2')
    expect(readFileSync(join(snapshotRoot, 'web/BUILD_ID'), 'utf8')).toBe('web-v2')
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
  const bin = join(root, 'bin')
  const pnpm = join(bin, 'pnpm')
  const git = join(bin, 'git')
  try {
    write(
      pnpm,
      `#!/bin/sh
case "$*" in
  *@optisensus/api*) mkdir -p apps/api/dist && printf api > apps/api/dist/main.js ;;
  *@optisensus/web*)
    mkdir -p apps/web/.next
    printf web > apps/web/.next/BUILD_ID
    rm -f apps/web/.next/secret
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
    writeFileSync(join(root, 'fail-copy'), '1')
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` }
    const failed = run(root, ['build', 'base-001-a'], env)
    expect(failed.status).not.toBe(0)
    const snapshotRoot = join(root, '.cache/releases/optisensus/base-001-a')
    expect(existsSync(snapshotRoot), '失败构建不应留下半成品快照').toBe(false)
    rmSync(join(root, 'fail-copy'))
    const retried = run(root, ['build', 'base-001-a'], env)
    expect(retried.status).toBe(0)
    expect(JSON.parse(readFileSync(join(snapshotRoot, 'manifest.json'), 'utf8'))).toMatchObject({
      releaseId: 'base-001-a',
    })
    expect(readFileSync(join(snapshotRoot, 'api/main.js'), 'utf8')).toBe('api')
    expect(readFileSync(join(snapshotRoot, 'web/BUILD_ID'), 'utf8')).toBe('web')
  } finally {
    const secret = join(root, 'apps/web/.next/secret')
    if (existsSync(secret)) chmodSync(secret, 0o600)
    rmSync(root, { recursive: true, force: true })
  }
})

test('Web 构建命令失败不破坏当前活动版本，修复后同版本可重试', () => {
  const root = workspace()
  const bin = join(root, 'bin')
  const pnpm = join(bin, 'pnpm')
  const git = join(bin, 'git')
  const apiActive = join(root, 'apps/api/dist')
  const webActive = join(root, 'apps/web/.next')
  try {
    write(join(apiActive, 'main.js'), 'api-v1')
    write(join(apiActive, 'release.json'), JSON.stringify({ releaseId: 'v1' }))
    write(join(webActive, 'BUILD_ID'), 'web-v1')
    write(join(webActive, 'release.json'), JSON.stringify({ releaseId: 'v1' }))
    write(pnpm, webBuildPnpmScript)
    write(
      git,
      `#!/bin/sh
if [ "$1" = "rev-parse" ]; then echo 0123456789abcdef0123456789abcdef01234567; fi
exit 0
`,
    )
    chmodSync(pnpm, 0o755)
    chmodSync(git, 0o755)
    writeFileSync(join(root, 'build-tag'), 'v2')
    writeFileSync(join(root, 'fail-web-build'), '1')
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` }
    const failed = run(root, ['build', 'v2'], env)
    expect(failed.status).not.toBe(0)
    expect(readFileSync(join(apiActive, 'main.js'), 'utf8')).toBe('api-v1')
    expect(readFileSync(join(webActive, 'BUILD_ID'), 'utf8')).toBe('web-v1')
    const snapshot = join(root, '.cache/releases/optisensus/v2')
    expect(existsSync(snapshot), '失败构建不应发布快照').toBe(false)
    rmSync(join(root, 'fail-web-build'))
    const retried = run(root, ['build', 'v2'], env)
    expect(retried.status).toBe(0)
    expect(readFileSync(join(apiActive, 'main.js'), 'utf8')).toBe('api-v1')
    expect(readFileSync(join(webActive, 'BUILD_ID'), 'utf8')).toBe('web-v1')
    expect(readFileSync(join(snapshot, 'api/main.js'), 'utf8')).toBe('api-v2')
    expect(readFileSync(join(snapshot, 'web/BUILD_ID'), 'utf8')).toBe('web-v2')
  } finally {
    if (existsSync(apiActive)) chmodSync(apiActive, 0o755)
    if (existsSync(webActive)) chmodSync(webActive, 0o755)
    rmSync(root, { recursive: true, force: true })
  }
})
