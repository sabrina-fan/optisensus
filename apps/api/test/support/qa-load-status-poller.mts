import assert from 'node:assert/strict'
import { creationBatchStatus } from './book-studio-creation-http-support.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import type { QaLoadFixtures } from './qa-load-fixtures.mts'
import type { LoadMetrics } from './qa-load-metrics.mts'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export type StatusPoller = {
  stop: () => Promise<{ rounds: number; errors: number }>
}

export function startStatusPoller(
  env: QaLoadEnvironment,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
): StatusPoller {
  let running = true
  let rounds = 0
  let errors = 0
  const loop = (async () => {
    while (running) {
      try {
        await metrics.timed('status.batchStatus', async () => {
          const response = await creationBatchStatus(env.ctx, env.groups.cy, fixtures.books.concurrent.bookId)
          assert.equal(response.status, 200)
        })
        await metrics.timed('status.depthList', async () => {
          const response = await env.ctx.client.request(
            `/v1/workbench/workspaces/${env.groups.ic.workspaceId}/workbenches/ic/projects/${fixtures.projectIc.id}/depth-jobs`,
            { cookie: env.groups.ic.account.cookie },
          )
          assert.equal(response.status, 200)
        })
        rounds += 1
      } catch {
        errors += 1
      }
      await sleep(250)
    }
  })()
  return {
    stop: async () => {
      running = false
      await loop.catch(() => undefined)
      return { rounds, errors }
    },
  }
}

export async function withPoller<T>(
  poller: StatusPoller,
  task: () => Promise<T>,
): Promise<{ value: T; polls: { rounds: number; errors: number } }> {
  try {
    const value = await task()
    return { value, polls: await poller.stop() }
  } catch (error) {
    await poller.stop()
    throw error
  }
}
