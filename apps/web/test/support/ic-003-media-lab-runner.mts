import assert from 'node:assert/strict'
import { after, before } from 'node:test'
import { MediaLabHarness } from './ic-003-media-lab-harness.mts'

let harness: MediaLabHarness | undefined

export function installMediaLab(): () => MediaLabHarness {
  before(
    async () => {
      harness = await MediaLabHarness.start()
    },
    { timeout: 40000 },
  )
  after(async () => {
    await harness?.close()
    harness = undefined
  })
  return () => {
    assert(harness, '媒体实验室浏览器环境未启动')
    return harness
  }
}
