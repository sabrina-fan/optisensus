import assert from 'node:assert/strict'
import { after, before } from 'node:test'
import { DirectorLabHarness } from './ic-005-director-lab-harness.mts'

let harness: DirectorLabHarness | undefined

export function installDirectorLab(): () => DirectorLabHarness {
  before(
    async () => {
      harness = await DirectorLabHarness.start()
    },
    { timeout: 40000 },
  )
  after(async () => {
    await harness?.close()
    harness = undefined
  })
  return () => {
    assert(harness, '导演台浏览器环境未启动')
    return harness
  }
}
