import assert from 'node:assert/strict'
import { after, before } from 'node:test'
import { PanoramaHarness } from './ic-004-panorama-harness.mts'

let harness: PanoramaHarness | undefined

export function installPanoramaHarness(): () => PanoramaHarness {
  before(
    async () => {
      harness = await PanoramaHarness.start()
    },
    { timeout: 40000 },
  )
  after(async () => {
    await harness?.close()
    harness = undefined
  })
  return () => {
    assert(harness, '全景实验室浏览器环境未启动')
    return harness
  }
}
