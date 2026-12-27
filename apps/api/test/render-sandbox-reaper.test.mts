import assert from 'node:assert/strict'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { runDockerQuiet } from '../src/render/sandbox-cli.ts'
import { resolveSandboxRuntimeConfig, type SandboxRuntimeConfig } from '../src/render/sandbox-config.ts'
import {
  registerActiveSandboxContainer,
  releaseActiveSandboxContainer,
  reapOrphanSandboxContainers,
  scheduleSandboxOrphanReap,
  type DockerQuietResult,
  type DockerRunner,
} from '../src/render/sandbox-reaper.ts'
import { tempDir } from './support/render-fixtures.mts'

const NOW = Date.parse('2026-12-25T12:00:00.000Z')
const GRACE = 60_000

type Fixture = {
  id: string
  name: string
  status: string
  created: string
  labels: Record<string, string> | undefined
  sandboxLabel?: boolean
}

function inspectJson(fixture: Fixture): string {
  const labels = fixture.labels
  return JSON.stringify([
    {
      Id: fixture.id,
      Name: `/${fixture.name}`,
      Created: fixture.created,
      State: { Status: fixture.status },
      Config: {
        Labels: labels === undefined ? null : { 'optisensus.render.sandbox': '1', ...labels },
      },
    },
  ])
}

function ago(ms: number): string {
  return new Date(NOW - ms).toISOString()
}

const FIXTURES: Fixture[] = [
  {
    id: 'aaaaaaaaaaaa',
    name: 'optisensus-render-active-1',
    status: 'running',
    created: ago(GRACE * 2),
    labels: { 'optisensus.render.job': 'job-active' },
  },
  {
    id: 'bbbbbbbbbbbb',
    name: 'optisensus-render-orphan-old',
    status: 'running',
    created: ago(GRACE * 2),
    labels: { 'optisensus.render.job': 'job-orphan-old' },
  },
  {
    id: 'cccccccccccc',
    name: 'optisensus-render-fresh',
    status: 'running',
    created: ago(5_000),
    labels: { 'optisensus.render.job': 'job-fresh' },
  },
  {
    id: 'dddddddddddd',
    name: 'optisensus-render-exited',
    status: 'exited',
    created: ago(5_000),
    labels: { 'optisensus.render.job': 'job-exited' },
  },
  {
    id: 'eeeeeeeeeeee',
    name: 'optisensus-render-no-job-label',
    status: 'running',
    created: ago(GRACE * 2),
    labels: {},
  },
  {
    id: 'ffffffffffff',
    name: 'optisensus-render-foreign',
    status: 'running',
    created: ago(GRACE * 2),
    labels: { 'optisensus.render.job': 'job-foreign' },
    sandboxLabel: false,
  },
]

function runnerForFixtures(calls: string[][], rmFailure = new Set<string>()): DockerRunner {
  return async (args): Promise<DockerQuietResult> => {
    calls.push([...args])
    if (args[0] === 'ps') {
      return { code: 0, stdout: `${FIXTURES.map((item) => item.id).join('\n')}\n`, stderr: '' }
    }
    if (args[0] === 'inspect') {
      const fixture = FIXTURES.find((item) => item.id === args[1])
      if (fixture === undefined) return { code: 1, stdout: '', stderr: 'missing' }
      const output =
        fixture.sandboxLabel === false
          ? JSON.stringify([
              {
                Id: fixture.id,
                Name: `/${fixture.name}`,
                Created: fixture.created,
                State: { Status: fixture.status },
                Config: { Labels: fixture.labels ?? null },
              },
            ])
          : inspectJson(fixture)
      return { code: 0, stdout: output, stderr: '' }
    }
    if (args[0] === 'rm') {
      return rmFailure.has(args[2] ?? '')
        ? { code: 1, stdout: '', stderr: 'busy' }
        : { code: 0, stdout: args[2] ?? '', stderr: '' }
    }
    return { code: 0, stdout: '', stderr: '' }
  }
}

test('孤儿回收仅移除已退出或超过宽限期且失去活跃执行的本系统容器', async () => {
  registerActiveSandboxContainer('optisensus-render-active-1', 'job-active')
  try {
    const calls: string[][] = []
    const report = await reapOrphanSandboxContainers(
      resolveSandboxRuntimeConfig({
        NODE_ENV: 'production',
        OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
        OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
      }),
      { now: NOW, graceMs: GRACE, runDocker: runnerForFixtures(calls) },
    )
    assert.equal(report.ok, true)
    assert.equal(report.scanned, FIXTURES.length)
    assert.deepEqual(
      report.removed.sort((left, right) => left.localeCompare(right)),
      ['bbbbbbbbbbbb', 'dddddddddddd'],
    )
    assert.ok(report.skipped >= 4)
    const ps = calls.find((args) => args[0] === 'ps')
    assert.ok(ps !== undefined)
    assert.ok(ps.includes('label=optisensus.render.sandbox=1'))
    const removed = calls.filter((args) => args[0] === 'rm').map((args) => args[2] ?? '')
    assert.deepEqual(
      removed.sort((left, right) => left.localeCompare(right)),
      ['bbbbbbbbbbbb', 'dddddddddddd'],
    )
  } finally {
    releaseActiveSandboxContainer('optisensus-render-active-1')
  }
})

test('孤儿回收移除失败时继续处理其他容器并报告错误', async () => {
  registerActiveSandboxContainer('optisensus-render-active-1', 'job-active')
  try {
    const calls: string[][] = []
    const report = await reapOrphanSandboxContainers(
      resolveSandboxRuntimeConfig({
        NODE_ENV: 'production',
        OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
        OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
      }),
      { now: NOW, graceMs: GRACE, runDocker: runnerForFixtures(calls, new Set(['bbbbbbbbbbbb'])) },
    )
    assert.equal(report.ok, true)
    assert.deepEqual(report.removed, ['dddddddddddd'])
    assert.ok(report.errors.length >= 1)
  } finally {
    releaseActiveSandboxContainer('optisensus-render-active-1')
  }
})

function writeReaperDockerScript(dir: string): string {
  const script = join(dir, 'reaper-docker.sh')
  const activeJson = inspectJson(FIXTURES[0]!)
  const orphanJson = inspectJson(FIXTURES[1]!)
  writeFileSync(
    script,
    `#!/bin/sh
printf '%s\\n' "$*" >> "$0.log"
case "$1" in
  ps) printf 'aaaaaaaaaaaa\\nbbbbbbbbbbbb\\n' ;;
  inspect)
    case "$2" in
      aaaaaaaaaaaa) printf '%s' '${activeJson}' ;;
      bbbbbbbbbbbb) printf '%s' '${orphanJson}' ;;
      *) exit 1 ;;
    esac ;;
  rm) exit 0 ;;
  *) exit 0 ;;
esac
`,
  )
  chmodSync(script, 0o755)
  return script
}

function configFor(script: string): SandboxRuntimeConfig {
  return resolveSandboxRuntimeConfig({
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
    OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: script,
  })
}

test('孤儿回收通过 fake docker CLI 清理由本系统标记的遗留容器且不误杀活跃容器', async (t) => {
  const dir = await tempDir(t, 'render-reaper-cli-')
  const script = writeReaperDockerScript(dir)
  registerActiveSandboxContainer('optisensus-render-active-1', 'job-active')
  try {
    const report = await reapOrphanSandboxContainers(configFor(script), {
      now: NOW,
      graceMs: GRACE,
      timeoutMs: 1_000,
    })
    assert.equal(report.ok, true)
    assert.deepEqual(report.removed, ['bbbbbbbbbbbb'])
    const log = readFileSync(`${script}.log`, 'utf8')
    assert.match(log, /ps -aq --filter label=optisensus\.render\.sandbox=1/u)
    assert.match(log, /rm -f bbbbbbbbbbbb/u)
    assert.doesNotMatch(log, /rm -f aaaaaaaaaaaa/u)
  } finally {
    releaseActiveSandboxContainer('optisensus-render-active-1')
  }
})

test('孤儿回收 docker CLI 超时与失败时不抛出且不清理容器', async (t) => {
  const dir = await tempDir(t, 'render-reaper-fail-')
  const slow = join(dir, 'slow-docker.sh')
  writeFileSync(
    slow,
    `#!/bin/sh
case "$1" in
  ps) sleep 5 ;;
esac
`,
  )
  chmodSync(slow, 0o755)
  const started = Date.now()
  const timedOut = await reapOrphanSandboxContainers(configFor(slow), { timeoutMs: 40 })
  assert.ok(Date.now() - started < 1_500, '回收应遵守命令超时')
  assert.equal(timedOut.ok, false)
  assert.ok(timedOut.errors.length >= 1)

  const failing = join(dir, 'failing-docker.sh')
  writeFileSync(failing, '#!/bin/sh\nexit 42\n')
  chmodSync(failing, 0o755)
  const failed = await reapOrphanSandboxContainers(configFor(failing), { timeoutMs: 500 })
  assert.equal(failed.ok, false)
  assert.deepEqual(failed.removed, [])
  assert.ok(failed.errors.length >= 1)
})

test('非阻塞回收调度入口触发后台清理且不阻塞调用方', { timeout: 2_000 }, async (t) => {
  const dir = await tempDir(t, 'render-reaper-schedule-')
  const script = join(dir, 'schedule-docker.sh')
  writeFileSync(
    script,
    `#!/bin/sh
printf '%s\\n' "$*" >> "$0.log"
exit 0
`,
  )
  // 直接启动系统解释器，避免新建可执行文件的首次启动耗尽命令时限。
  const config = configFor('/bin/sh')
  const timeoutMs = 500
  const probes: Promise<DockerQuietResult>[] = []
  const runDocker: DockerRunner = (args) => {
    const probe = runDockerQuiet(config, [script, ...args], timeoutMs)
    probes.push(probe)
    return probe
  }
  const started = Date.now()
  assert.equal(scheduleSandboxOrphanReap(config, { timeoutMs, runDocker }), undefined)
  assert.ok(Date.now() - started < 50, '调度不应阻塞调用方')
  assert.equal(probes.length, 0, '调用栈内不应执行探测')
  await nextTurn()
  assert.equal(probes.length, 1)
  const result = await probes[0]!
  assert.equal(result.code, 0, result.stderr)
  assert.ok(existsSync(`${script}.log`), '后台调度应执行回收探测')
  assert.equal(
    readFileSync(`${script}.log`, 'utf8').trim(),
    'ps -aq --filter label=optisensus.render.sandbox=1',
  )
})

test('同范围回收在途去重，不阻塞其他范围，失败结束后允许重新调度', { timeout: 2_000 }, async () => {
  const config = configFor('synthetic-reaper-a')
  const other = configFor('synthetic-reaper-b')
  const calls: string[][] = []
  let fail!: () => void
  const pending = new Promise<DockerQuietResult>((resolve) => {
    fail = () => resolve({ code: 42, stdout: '', stderr: 'busy' })
  })
  const runDocker: DockerRunner = async (args) => {
    calls.push([...args])
    if (calls.length === 1) return pending
    return { code: 0, stdout: '', stderr: '' }
  }
  const otherCalls: string[][] = []
  const schedule = () => scheduleSandboxOrphanReap(config, { runDocker })
  schedule()
  schedule()
  await nextTurn()
  schedule()
  scheduleSandboxOrphanReap(other, {
    runDocker: async (args) => {
      otherCalls.push([...args])
      return { code: 0, stdout: '', stderr: '' }
    },
  })
  await nextTurn()
  const ps = ['ps', '-aq', '--filter', 'label=optisensus.render.sandbox=1']
  assert.deepEqual(calls, [ps])
  assert.deepEqual(otherCalls, [ps])
  fail()
  await nextTurn()
  schedule()
  await nextTurn()
  assert.deepEqual(calls, [ps, ps])
})
