import { hostname } from 'node:os'
import { join } from 'node:path'
import {
  registerActiveSandboxContainer,
  releaseActiveSandboxContainer,
  reapOrphanSandboxContainers,
  type OrphanReapOptions,
  type OrphanReapReport,
} from '../../src/render/sandbox-reaper.ts'
import { reserveWorkerSlot } from '../../src/render/worker-ledger.ts'
import { workerStateDir } from '../../src/render/worker-state.ts'
import {
  GRACE,
  NOW,
  SCOPE_A,
  SCOPE_B,
  SCOPE_C,
  ago,
  configFor,
  fixture,
  removedIds,
  runnerForFixtures,
  type Fixture,
} from './render-reaper-fixtures.mts'

export type SharedScopeResult = {
  calls: string[][]
  report: OrphanReapReport
  removed: string[]
}

export type FailClosedResult = {
  filtered: { calls: string[][]; report: OrphanReapReport; removed: string[] }
  mismatch: { calls: string[][]; report: OrphanReapReport }
  invalid: { calls: string[][]; report: OrphanReapReport }
  missing: { calls: string[][]; report: OrphanReapReport }
}

export type RepeatResult = {
  calls: string[][]
  first: OrphanReapReport
  second: OrphanReapReport
}

type FixtureRow = readonly [
  id: string,
  name: string,
  status: string,
  ageMs: number,
  jobId: string | undefined,
  ownerScope: string | undefined,
  sandboxLabel?: boolean,
]

function fixtureRow([id, name, status, ageMs, jobId, ownerScope, sandboxLabel]: FixtureRow): Fixture {
  return fixture({
    id,
    name,
    status,
    created: ago(ageMs),
    ...(jobId === undefined ? {} : { jobId }),
    ...(ownerScope === undefined ? {} : { ownerScope }),
    ...(sandboxLabel === false ? { sandboxLabel: false } : {}),
  })
}

function sharedScopeLocalFixtures(): Fixture[] {
  return [
    fixtureRow([
      'a00000000001',
      'optisensus-render-scope-a-active',
      'running',
      GRACE * 2,
      'job-a-active',
      SCOPE_A,
    ]),
    fixtureRow([
      'a00000000002',
      'optisensus-render-scope-a-exited',
      'exited',
      5_000,
      'job-a-exited',
      SCOPE_A,
    ]),
    fixtureRow([
      'a00000000003',
      'optisensus-render-scope-a-overdue',
      'running',
      GRACE * 2,
      'job-a-overdue',
      SCOPE_A,
    ]),
    fixtureRow(['a00000000004', 'optisensus-render-scope-a-fresh', 'running', 5_000, 'job-a-fresh', SCOPE_A]),
  ]
}

function sharedScopeForeignFixtures(): Fixture[] {
  return [
    fixtureRow([
      'b00000000001',
      'optisensus-render-scope-b-active',
      'running',
      GRACE * 2,
      'job-a-exited',
      SCOPE_B,
    ]),
    fixtureRow([
      'b00000000002',
      'optisensus-render-scope-b-exited',
      'exited',
      5_000,
      'job-b-exited',
      SCOPE_B,
    ]),
    fixtureRow(['c00000000001', 'optisensus-render-no-owner', 'exited', 5_000, 'job-no-owner', undefined]),
    fixtureRow([
      'c00000000002',
      'optisensus-render-forged-owner',
      'exited',
      5_000,
      'job-forged-owner',
      'forged-owner',
    ]),
    fixtureRow([
      'c00000000003',
      'optisensus-render-other-scope',
      'exited',
      5_000,
      'job-other-scope',
      SCOPE_C,
    ]),
  ]
}

function sharedScopeFixtures(): Fixture[] {
  return [...sharedScopeLocalFixtures(), ...sharedScopeForeignFixtures()]
}

export async function reapSharedScopeFixtures(): Promise<SharedScopeResult> {
  const fixtures = sharedScopeFixtures()
  const calls: string[][] = []
  registerActiveSandboxContainer(SCOPE_A, 'optisensus-render-scope-a-active', 'job-a-active')
  registerActiveSandboxContainer(SCOPE_B, 'optisensus-render-scope-b-active', 'job-a-exited')
  try {
    const report = await reapOrphanSandboxContainers(configFor('synthetic-docker'), {
      now: NOW,
      graceMs: GRACE,
      ownerScope: SCOPE_A,
      runDocker: runnerForFixtures(fixtures, calls),
    })
    return { calls, report, removed: removedIds(calls) }
  } finally {
    releaseActiveSandboxContainer(SCOPE_A, 'optisensus-render-scope-a-active')
    releaseActiveSandboxContainer(SCOPE_B, 'optisensus-render-scope-b-active')
  }
}

function failClosedFixtures(): Fixture[] {
  return [
    fixtureRow(['d00000000001', 'valid-exited', 'exited', 5_000, 'job-valid', SCOPE_A]),
    fixtureRow(['d00000000002', 'other-scope', 'exited', 5_000, 'job-other', SCOPE_B]),
    fixtureRow(['d00000000003', 'missing-owner', 'exited', 5_000, 'job-missing-owner', undefined]),
    fixtureRow(['d00000000004', 'invalid-owner', 'exited', 5_000, 'job-invalid-owner', 'invalid']),
    fixtureRow(['d00000000005', 'no-sandbox', 'exited', 5_000, 'job-no-sandbox', SCOPE_A, false]),
  ]
}

export async function reapFailClosedFixtures(): Promise<FailClosedResult> {
  const fixtures = failClosedFixtures()
  const filteredCalls: string[][] = []
  const filtered = await reapOrphanSandboxContainers(configFor('synthetic-docker'), {
    now: NOW,
    graceMs: GRACE,
    ownerScope: SCOPE_A,
    runDocker: runnerForFixtures(fixtures, filteredCalls, { ignoreFilters: true }),
  })
  const mismatchCalls: string[][] = []
  const mismatch = await reapOrphanSandboxContainers(configFor('synthetic-docker'), {
    now: NOW,
    graceMs: GRACE,
    ownerScope: SCOPE_A,
    runDocker: runnerForFixtures([fixtures[0]!], mismatchCalls, {
      ignoreFilters: true,
      inspectIdOverride: new Map([['d00000000001', '9'.repeat(64)]]),
    }),
  })
  const invalidCalls: string[][] = []
  const invalid = await reapOrphanSandboxContainers(configFor('synthetic-docker'), {
    ownerScope: 'not-a-scope',
    runDocker: runnerForFixtures(fixtures, invalidCalls, { ignoreFilters: true }),
  })
  const missingCalls: string[][] = []
  const missing = await reapOrphanSandboxContainers(configFor('synthetic-docker'), {
    now: NOW,
    runDocker: runnerForFixtures(fixtures, missingCalls),
  } as unknown as OrphanReapOptions)
  return {
    filtered: { calls: filteredCalls, report: filtered, removed: removedIds(filteredCalls) },
    mismatch: { calls: mismatchCalls, report: mismatch },
    invalid: { calls: invalidCalls, report: invalid },
    missing: { calls: missingCalls, report: missing },
  }
}

function lifecycleFixtures(): Fixture[] {
  return [
    fixtureRow(['aaaaaaaaaaaa', 'optisensus-render-active-1', 'running', GRACE * 2, 'job-active', SCOPE_A]),
    fixtureRow([
      'bbbbbbbbbbbb',
      'optisensus-render-orphan-old',
      'running',
      GRACE * 2,
      'job-orphan-old',
      SCOPE_A,
    ]),
    fixtureRow(['cccccccccccc', 'optisensus-render-fresh', 'running', 5_000, 'job-fresh', SCOPE_A]),
    fixtureRow(['dddddddddddd', 'optisensus-render-exited', 'exited', 5_000, 'job-exited', SCOPE_A]),
    fixtureRow(['eeeeeeeeeeee', 'optisensus-render-no-job-label', 'running', GRACE * 2, undefined, SCOPE_A]),
    fixtureRow([
      'ffffffffffff',
      'optisensus-render-foreign',
      'running',
      GRACE * 2,
      'job-foreign',
      SCOPE_A,
      false,
    ]),
  ]
}

export async function reapLifecycleFixtures(): Promise<SharedScopeResult> {
  const fixtures = lifecycleFixtures()
  const calls: string[][] = []
  registerActiveSandboxContainer(SCOPE_A, 'optisensus-render-active-1', 'job-active')
  try {
    const report = await reapOrphanSandboxContainers(configFor('synthetic-docker'), {
      now: NOW,
      graceMs: GRACE,
      ownerScope: SCOPE_A,
      runDocker: runnerForFixtures(fixtures, calls),
    })
    return { calls, report, removed: removedIds(calls) }
  } finally {
    releaseActiveSandboxContainer(SCOPE_A, 'optisensus-render-active-1')
  }
}

export async function reapRmFailureFixtures(): Promise<SharedScopeResult> {
  const fixtures = lifecycleFixtures().filter(
    (item) => item.id !== 'cccccccccccc' && item.id !== 'eeeeeeeeeeee',
  )
  const calls: string[][] = []
  registerActiveSandboxContainer(SCOPE_A, 'optisensus-render-active-1', 'job-active')
  try {
    const report = await reapOrphanSandboxContainers(configFor('synthetic-docker'), {
      now: NOW,
      graceMs: GRACE,
      ownerScope: SCOPE_A,
      runDocker: runnerForFixtures(fixtures, calls, { rmFailure: new Set(['bbbbbbbbbbbb']) }),
    })
    return { calls, report, removed: removedIds(calls) }
  } finally {
    releaseActiveSandboxContainer(SCOPE_A, 'optisensus-render-active-1')
  }
}

export async function reapRepeatedFixtures(): Promise<RepeatResult> {
  const fixtures = [
    fixtureRow(['e00000000001', 'repeat-one', 'exited', 5_000, 'job-repeat-one', SCOPE_A]),
    fixtureRow(['e00000000002', 'repeat-two', 'running', GRACE * 2, 'job-repeat-two', SCOPE_A]),
  ]
  const calls: string[][] = []
  const options = {
    ownerScope: SCOPE_A,
    now: NOW,
    graceMs: GRACE,
    runDocker: runnerForFixtures(fixtures, calls, {
      duplicateOutput: true,
      fullInspectId: true,
      removeOnRm: true,
    }),
  }
  const first = await reapOrphanSandboxContainers(configFor('synthetic-docker'), options)
  const second = await reapOrphanSandboxContainers(configFor('synthetic-docker'), options)
  return { calls, first, second }
}

export async function seedScopedReservation(workRoot: string) {
  const outcome = await reserveWorkerSlot(
    workRoot,
    {
      maxConcurrency: 2,
      totalMemoryBytes: 3 * 1024 * 1024 * 1024,
      totalTmpfsBytes: 3 * 512 * 1024 * 1024,
      totalTempDiskBytes: 3 * 1024 * 1024 * 1024,
    },
    {
      owner: { pid: process.pid, hostname: hostname(), instance: 'scope-ledger-test' },
      requestId: '12345678',
      jobId: 'aaaaaaaa1111',
      containerName: 'optisensus-render-aaaaaaaa1111-12345678',
      kind: 'command',
      memoryBytes: 1024 * 1024 * 1024,
      tmpfsBytes: 512 * 1024 * 1024,
      tempDiskBytes: 1024 * 1024 * 1024,
      leaseMs: 60_000,
    },
  )
  const ledgerPath = join(workerStateDir(workRoot), 'ledger.json')
  return { ledgerPath, outcome }
}
