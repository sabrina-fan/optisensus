import assert from 'node:assert/strict'
import { createAssistantCanvas, listChanges, runAssistant } from './canvas-assistant-http.mts'
import { runBody, type AssistantSuite } from './canvas-assistant-suite.mts'

export async function runHistoryLimits(suite: AssistantSuite) {
  // 冷启动只验证真实业务边界，不预执行别的手册。
  const { harness, initial: sc } = suite
  const { id } = await createAssistantCanvas(harness, sc)
  const before = harness.simulator.requests.length
  const content = '写剧本，四视图角色设定表和分镜拼图，多镜头广告片生成视频、续写、调色、旁白配音、整理画布'
  const response = await runAssistant(harness, sc, id, {
    ...runBody(undefined, 'canvas-chat', content),
    idempotencyKey: 'oversized-guides',
  })
  assert.equal(response.status, 400)
  assert.equal((response.body as { code: string }).code, 'INVALID_ASSISTANT_INPUT')
  assert.equal(harness.simulator.requests.length, before)
  assert.deepEqual(await listChanges(harness, sc, id), [])
}
