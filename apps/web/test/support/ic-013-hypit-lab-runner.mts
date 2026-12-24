import assert from 'node:assert/strict'
import { after, before } from 'node:test'
import { HypitLabHarness } from './ic-013-hypit-lab-harness.mts'

let harness: HypitLabHarness | undefined

export function installHypitLab(): () => HypitLabHarness {
  before(
    async () => {
      harness = await HypitLabHarness.start()
    },
    { timeout: 40000 },
  )
  after(async () => {
    await harness?.close()
    harness = undefined
  })
  return () => {
    assert(harness, 'Hypit 实验室浏览器环境未启动')
    return harness
  }
}
