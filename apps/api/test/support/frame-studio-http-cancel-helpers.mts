import assert from 'node:assert/strict'
import type { StudioScenario } from './frame-studio-http-harness.mts'
import { get, harness, post } from './frame-studio-http-helpers.mts'
import { accountOf, type SummaryView } from './usage-http-harness.mts'

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function reconcile(sc: StudioScenario, jobId: string): Promise<Record<string, unknown>> {
  const response = await post(sc, `${harness().jobPath(sc)}/${jobId}/reconcile`)
  assert.equal(response.status, 200, response.text)
  return (response.body as { job: Record<string, unknown> }).job
}

export async function cancelJob(sc: StudioScenario, jobId: string): Promise<Record<string, unknown>> {
  const response = await post(sc, `${harness().jobPath(sc)}/${jobId}/cancel`)
  assert.equal(response.status, 200, response.text)
  return (response.body as { job: Record<string, unknown> }).job
}

export async function getJob(sc: StudioScenario, jobId: string): Promise<Record<string, unknown>> {
  const response = await get(sc, `${harness().jobPath(sc)}/${jobId}`)
  assert.equal(response.status, 200, response.text)
  return (response.body as { job: Record<string, unknown> }).job
}

export function accountView(view: SummaryView, unit: string) {
  const account = accountOf(view, unit)
  return { reserved: account.reservedAmount, settled: account.settledAmount }
}

export async function solvePendingCancel(
  sc: StudioScenario,
  jobId: string,
): Promise<Record<string, unknown>> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const current = await getJob(sc, jobId)
    if (current.status === 'cancelled') return current
    const next = await reconcile(sc, jobId)
    if (next.status === 'cancelled') return next
    await delay(60)
  }
  throw new Error('取消未在预期时间内确认')
}

export function assertLedgerZero(summary: SummaryView): void {
  const releases = summary.ledgerEntries.filter((entry) => entry.kind === 'release')
  const settles = summary.ledgerEntries.filter((entry) => entry.kind === 'settle')
  assert.equal(releases.length, 2)
  assert.equal(settles.length, 0)
}
