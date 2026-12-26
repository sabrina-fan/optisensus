import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildSandboxMounts } from '../../src/render/sandbox-job.ts'
import type { SandboxScratch } from '../../src/render/scratch.ts'
import { WORKER_PROTOCOL_VERSION } from '../../src/render/worker-protocol.ts'
import { workerStateDir } from '../../src/render/worker-ledger.ts'
import { JOB_C } from './render-worker-harness.mts'

export function mountsOf(scratch: SandboxScratch) {
  return buildSandboxMounts(scratch).map((mount) => ({ ...mount }))
}

export function commandRequest(
  scratch: SandboxScratch,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    type: 'command',
    protocol: WORKER_PROTOCOL_VERSION,
    requestId: '12345678',
    jobId: JOB_C,
    toolRole: 'ffmpeg',
    args: ['-version'],
    mounts: mountsOf(scratch),
    env: {},
    timeoutMs: 5_000,
    label: '工作进程合成命令',
    ...overrides,
  }
}

export function streamRequest(
  scratch: SandboxScratch,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    type: 'stream',
    protocol: WORKER_PROTOCOL_VERSION,
    requestId: '87654321',
    jobId: JOB_C,
    toolRole: 'chromium',
    args: ['--no-sandbox', '--remote-debugging-pipe', 'about:blank'],
    mounts: mountsOf(scratch),
    env: {},
    timeoutMs: 5_000,
    label: 'Chromium',
    ...overrides,
  }
}

export type LedgerEntry = {
  requestId: string
  jobId: string
  containerName: string
  owner?: { pid: number }
}

export function ledgerEntries(workRoot: string): LedgerEntry[] {
  const path = join(workerStateDir(workRoot), 'ledger.json')
  if (!existsSync(path)) return []
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as {
    reservations?: Record<string, LedgerEntry>
  }
  return Object.values(parsed.reservations ?? {})
}

export async function waitFor<T>(
  description: string,
  read: () => T | undefined,
  timeoutMs = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = read()
    if (value !== undefined) return value
    if (Date.now() >= deadline) assert.fail(`等待超时：${description}`)
    await new Promise((resolveWait) => setTimeout(resolveWait, 20))
  }
}

export async function waitForReservation(workRoot: string, jobId: string): Promise<LedgerEntry> {
  return waitFor(`账本登记 ${jobId}`, () => ledgerEntries(workRoot).find((entry) => entry.jobId === jobId))
}

export async function waitForReservationCount(workRoot: string, count: number): Promise<void> {
  await waitFor(`账本登记数量=${count}`, () => (ledgerEntries(workRoot).length === count ? true : undefined))
}
