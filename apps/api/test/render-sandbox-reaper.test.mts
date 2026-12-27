import assert from 'node:assert/strict'
import {
  chmodSync,
  existsSync,
  lstatSync,
  readFileSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { runDockerQuiet } from '../src/render/sandbox-cli.ts'
import {
  registerActiveSandboxContainer,
  releaseActiveSandboxContainer,
  reapOrphanSandboxContainers,
  scheduleSandboxOrphanReap,
  type DockerQuietResult,
  type DockerRunner,
} from '../src/render/sandbox-reaper.ts'
import { sweepWorkerLedger } from '../src/render/worker-ledger.ts'
import {
  ensureWorkerOwnerScope,
  readWorkerOwnerScope,
  workerOwnerScopePath,
  workerStateDir,
} from '../src/render/worker-state.ts'
import { expectRenderRejection, tempDir } from './support/render-fixtures.mts'
import {
  GRACE,
  NOW,
  SCOPE_A,
  SCOPE_B,
  configFor,
  psForScope,
  removedIds,
  writeReaperDockerScript,
} from './support/render-reaper-fixtures.mts'
import {
  reapFailClosedFixtures,
  reapLifecycleFixtures,
  reapRepeatedFixtures,
  reapRmFailureFixtures,
  reapSharedScopeFixtures,
  seedScopedReservation,
} from './support/render-reaper-scenarios.mts'

test('孤儿回收在共享 daemon 上只查询和处理本工作根 owner scope', async () => {
  const { calls, report, removed } = await reapSharedScopeFixtures()
  assert.deepEqual(removed, ['a00000000002', 'a00000000003'])
  assert.deepEqual(
    report.removed.sort((left, right) => left.localeCompare(right)),
    ['a00000000002', 'a00000000003'],
  )
  assert.equal(report.ok, true)
  const ps = calls.find((args) => args[0] === 'ps')
  assert.ok(ps !== undefined)
  assert.ok(ps.includes('label=optisensus.render.sandbox=1'))
  assert.ok(ps.includes(`label=optisensus.render.owner=${SCOPE_A}`))
})

test('owner scope 缺失、伪造、错配或 inspect 身份不符时清理器 fail closed', async () => {
  const result = await reapFailClosedFixtures()
  assert.equal(result.filtered.report.ok, true)
  assert.deepEqual(result.filtered.removed, ['d00000000001'])
  assert.ok(result.filtered.report.skipped >= 4)
  assert.deepEqual(result.mismatch.report.removed, [])
  assert.ok(result.mismatch.report.errors.some((message) => message.includes('different container')))
  assert.equal(result.invalid.report.ok, false)
  assert.deepEqual(result.invalid.calls, [])
  assert.equal(result.missing.report.ok, false)
  assert.deepEqual(result.missing.calls, [])
})

test('孤儿回收仅移除已退出或超过宽限期且失去活跃执行的本系统容器', async () => {
  const { calls, report, removed } = await reapLifecycleFixtures()
  assert.equal(report.ok, true)
  assert.equal(report.scanned, 5)
  assert.deepEqual(
    report.removed.sort((left, right) => left.localeCompare(right)),
    ['bbbbbbbbbbbb', 'dddddddddddd'],
  )
  assert.ok(report.skipped >= 3)
  const ps = calls.find((args) => args[0] === 'ps')
  assert.ok(ps !== undefined)
  assert.ok(ps.includes('label=optisensus.render.sandbox=1'))
  assert.ok(ps.includes(`label=optisensus.render.owner=${SCOPE_A}`))
  assert.deepEqual(removed, ['bbbbbbbbbbbb', 'dddddddddddd'])
})

test('孤儿回收移除失败时继续处理其他容器并报告错误', async () => {
  const { report } = await reapRmFailureFixtures()
  assert.equal(report.ok, true)
  assert.deepEqual(report.removed, ['dddddddddddd'])
  assert.ok(report.errors.length >= 1)
})

test('重复清理对重复 ID、短容器 ID 和再次扫描保持幂等', async () => {
  const { calls, first, second } = await reapRepeatedFixtures()
  assert.equal(first.scanned, 2)
  assert.deepEqual(
    first.removed.sort((left, right) => left.localeCompare(right)),
    ['e00000000001', 'e00000000002'],
  )
  assert.deepEqual(removedIds(calls), ['e00000000001', 'e00000000002'])
  assert.equal(second.scanned, 0)
  assert.deepEqual(second.removed, [])
  assert.deepEqual(removedIds(calls), ['e00000000001', 'e00000000002'])
})

test('孤儿回收通过 fake docker CLI 清理由本系统标记的遗留容器且不误杀活跃容器', async (t) => {
  const dir = await tempDir(t, 'render-reaper-cli-')
  const script = writeReaperDockerScript(dir)
  registerActiveSandboxContainer(SCOPE_A, 'optisensus-render-active-1', 'job-active')
  try {
    const report = await reapOrphanSandboxContainers(configFor(script), {
      ownerScope: SCOPE_A,
      now: NOW,
      graceMs: GRACE,
      timeoutMs: 1_000,
    })
    assert.equal(report.ok, true)
    assert.deepEqual(report.removed, ['bbbbbbbbbbbb'])
    const log = readFileSync(`${script}.log`, 'utf8')
    assert.match(log, /ps -aq --filter label=optisensus\.render\.sandbox=1 --filter/u)
    assert.ok(log.includes(`label=optisensus.render.owner=${SCOPE_A}`))
    assert.match(log, /rm -f bbbbbbbbbbbb/u)
    assert.doesNotMatch(log, /rm -f aaaaaaaaaaaa/u)
  } finally {
    releaseActiveSandboxContainer(SCOPE_A, 'optisensus-render-active-1')
  }
})

test('孤儿回收 docker CLI 超时与失败时不抛出且不清理容器', async (t) => {
  const dir = await tempDir(t, 'render-reaper-fail-')
  const slow = join(dir, 'slow-docker.sh')
  writeFileSync(slow, `#!/bin/sh\ncase "$1" in\n  ps) sleep 5 ;;\nesac\n`)
  chmodSync(slow, 0o755)
  const started = Date.now()
  const timedOut = await reapOrphanSandboxContainers(configFor(slow), {
    ownerScope: SCOPE_A,
    timeoutMs: 40,
  })
  assert.ok(Date.now() - started < 1_500, '回收应遵守命令超时')
  assert.equal(timedOut.ok, false)
  assert.ok(timedOut.errors.length >= 1)
  const failing = join(dir, 'failing-docker.sh')
  writeFileSync(failing, '#!/bin/sh\nexit 42\n')
  chmodSync(failing, 0o755)
  const failed = await reapOrphanSandboxContainers(configFor(failing), {
    ownerScope: SCOPE_A,
    timeoutMs: 500,
  })
  assert.equal(failed.ok, false)
  assert.deepEqual(failed.removed, [])
  assert.ok(failed.errors.length >= 1)
})

test('非阻塞回收调度入口触发后台清理且不阻塞调用方', { timeout: 2_000 }, async (t) => {
  const dir = await tempDir(t, 'render-reaper-schedule-')
  const script = join(dir, 'schedule-docker.sh')
  writeFileSync(script, `#!/bin/sh\nprintf '%s\\n' "$*" >> "$0.log"\nexit 0\n`)
  const config = configFor('/bin/sh')
  const timeoutMs = 500
  const probes: Promise<DockerQuietResult>[] = []
  const runDocker: DockerRunner = (args) => {
    const probe = runDockerQuiet(config, [script, ...args], timeoutMs)
    probes.push(probe)
    return probe
  }
  const started = Date.now()
  assert.equal(scheduleSandboxOrphanReap(config, { ownerScope: SCOPE_A, timeoutMs, runDocker }), undefined)
  assert.ok(Date.now() - started < 50, '调度不应阻塞调用方')
  assert.equal(probes.length, 0, '调用栈内不应执行探测')
  await nextTurn()
  assert.equal(probes.length, 1)
  const result = await probes[0]!
  assert.equal(result.code, 0, result.stderr)
  assert.ok(existsSync(`${script}.log`), '后台调度应执行回收探测')
  assert.equal(readFileSync(`${script}.log`, 'utf8').trim(), psForScope(SCOPE_A).join(' '))
})

test('同 scope 回收在途去重，不同 scope 互不阻塞，失败结束后允许重新调度', { timeout: 2_000 }, async () => {
  const config = configFor('synthetic-reaper')
  const callsA: string[][] = []
  const callsB: string[][] = []
  let finish!: () => void
  const pending = new Promise<DockerQuietResult>((resolve) => {
    finish = () => resolve({ code: 42, stdout: '', stderr: 'busy' })
  })
  const runA: DockerRunner = async (args) => {
    callsA.push([...args])
    return callsA.length === 1 ? pending : { code: 0, stdout: '', stderr: '' }
  }
  const runB: DockerRunner = async (args) => {
    callsB.push([...args])
    return { code: 0, stdout: '', stderr: '' }
  }
  try {
    const scheduleA = () => scheduleSandboxOrphanReap(config, { ownerScope: SCOPE_A, runDocker: runA })
    scheduleA()
    scheduleA()
    scheduleSandboxOrphanReap(config, { ownerScope: SCOPE_B, runDocker: runB })
    await nextTurn()
    assert.deepEqual(callsA, [psForScope(SCOPE_A)])
    assert.deepEqual(callsB, [psForScope(SCOPE_B)])
    finish()
    await nextTurn()
    scheduleA()
    await nextTurn()
    assert.deepEqual(callsA, [psForScope(SCOPE_A), psForScope(SCOPE_A)])
  } finally {
    finish()
  }
})

test('owner scope 持久绑定工作根并写入私有 ledger', async (t) => {
  const rootA = await tempDir(t, 'render-scope-a-')
  const rootB = await tempDir(t, 'render-scope-b-')
  const scopeA = await ensureWorkerOwnerScope(rootA)
  const scopeB = await ensureWorkerOwnerScope(rootB)
  assert.match(scopeA, /^[0-9a-f]{64}$/u)
  assert.equal(await ensureWorkerOwnerScope(rootA), scopeA)
  assert.notEqual(scopeA, scopeB)
  assert.equal(statSync(workerStateDir(rootA)).mode & 0o777, 0o700)
  assert.equal(lstatSync(workerOwnerScopePath(rootA)).mode & 0o777, 0o600)
  const { ledgerPath, outcome } = await seedScopedReservation(rootA)
  assert.equal(outcome.reserved, true)
  const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')) as {
    version: number
    scope: string
    reservations: Record<string, { ownerScope?: string }>
  }
  assert.equal(ledger.version, 2)
  assert.equal(ledger.scope, scopeA)
  const reservations = Object.values(ledger.reservations)
  assert.equal(reservations.length, 1)
  assert.equal(reservations[0]?.ownerScope, scopeA)
  const sweep = await sweepWorkerLedger(rootA, scopeA)
  assert.ok(sweep.activeContainerNames.has('optisensus-render-aaaaaaaa1111-12345678'))
})

test('并发启动同一工作根原子复用同一 owner scope', async (t) => {
  const root = await tempDir(t, 'render-scope-concurrent-')
  const scopes = await Promise.all(Array.from({ length: 8 }, () => ensureWorkerOwnerScope(root)))
  assert.equal(new Set(scopes).size, 1)
  assert.equal(await readWorkerOwnerScope(root), scopes[0])
})

test('ledger scope 错配与不可信 owner scope 文件均拒绝清理', async (t) => {
  const rootA = await tempDir(t, 'render-scope-corrupt-')
  const rootB = await tempDir(t, 'render-scope-file-')
  const scopeA = await ensureWorkerOwnerScope(rootA)
  const scopeB = await ensureWorkerOwnerScope(rootB)
  const { ledgerPath, outcome } = await seedScopedReservation(rootA)
  assert.equal(outcome.reserved, true)
  const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8')) as {
    scope: string
    reservations: Record<string, { ownerScope?: string }>
  }
  const reservation = Object.values(ledger.reservations)[0]!
  ledger.scope = 'f'.repeat(64)
  writeFileSync(ledgerPath, JSON.stringify(ledger))
  await expectRenderRejection(
    sweepWorkerLedger(rootA, scopeA),
    'RENDER_SANDBOX_UNAVAILABLE',
    'WORKER_STATE_CORRUPT',
  )
  ledger.scope = scopeA
  reservation.ownerScope = 'e'.repeat(64)
  writeFileSync(ledgerPath, JSON.stringify(ledger))
  await expectRenderRejection(
    sweepWorkerLedger(rootA, scopeA),
    'RENDER_SANDBOX_UNAVAILABLE',
    'WORKER_STATE_CORRUPT',
  )
  const legacyRoot = await tempDir(t, 'render-scope-legacy-')
  const legacyScope = await ensureWorkerOwnerScope(legacyRoot)
  writeFileSync(
    join(workerStateDir(legacyRoot), 'ledger.json'),
    JSON.stringify({ version: 1, reservations: { legacy: {} } }),
  )
  await expectRenderRejection(
    sweepWorkerLedger(legacyRoot, legacyScope),
    'RENDER_SANDBOX_UNAVAILABLE',
    'WORKER_STATE_CORRUPT',
  )
  chmodSync(workerOwnerScopePath(rootB), 0o644)
  await expectRenderRejection(
    readWorkerOwnerScope(rootB),
    'RENDER_SANDBOX_UNAVAILABLE',
    'WORKER_SCOPE_CORRUPT',
  )
  chmodSync(workerOwnerScopePath(rootB), 0o600)
  const copiedScope = join(rootB, 'copied-owner-scope')
  writeFileSync(copiedScope, `${scopeB}\n`, { mode: 0o600 })
  unlinkSync(workerOwnerScopePath(rootB))
  symlinkSync(copiedScope, workerOwnerScopePath(rootB))
  await expectRenderRejection(
    readWorkerOwnerScope(rootB),
    'RENDER_SANDBOX_UNAVAILABLE',
    'WORKER_SCOPE_CORRUPT',
  )
})
