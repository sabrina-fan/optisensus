import assert from 'node:assert/strict'
import test from 'node:test'
import { mediaGrant, mediaTool } from '../app/ic-010/assistant-lab/media-tools.ts'
test('视频问答进入媒体审批并单独选择视觉模型', () => {
  assert.equal(mediaGrant(['analyze_video']), true)
  assert.equal(mediaTool('analyze_video')?.purpose, 'text.generate')
})
