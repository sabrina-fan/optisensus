import assert from 'node:assert/strict'
import { after, before } from 'node:test'
import { CanvasLabHarness } from './ic-002-canvas-lab-harness.mts'

let harness: CanvasLabHarness | undefined

export function installCanvasLab(): () => CanvasLabHarness {
  before(
    async () => {
      harness = await CanvasLabHarness.start()
    },
    { timeout: 40000 },
  )
  after(async () => {
    await harness?.close()
    harness = undefined
  })
  return () => {
    assert(harness, '画布实验室浏览器环境未启动')
    return harness
  }
}
