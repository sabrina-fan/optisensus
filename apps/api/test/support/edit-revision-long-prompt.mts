import assert from 'node:assert/strict'
import type { ModelInvocationInput } from '../../src/mp-005-contract.ts'
import type { ApiResponse } from './identity-http-client.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'

export async function checkLongPrompt(s: {
  base: { profileKey: string }
  submits: () => Mp005Simulator['requests']
  req: (path: string, body?: unknown) => Promise<ApiResponse>
}) {
  const patch = (prompt: string, annotationIds: string[] = []) =>
    s.req('/patches/generate', {
      ...s.base,
      inputVersion: 2,
      expectedFlowVersion: 3,
      idempotencyKey: 'long-prompt',
      prompt,
      annotationIds,
    })
  const prompt = '甲'.repeat(13_999) + '尾'
  const before = s.submits().length
  assert.equal((await patch(prompt + '乙')).status, 400)
  assert.equal(s.submits().length, before)
  const result = await patch(prompt)
  assert.equal(result.status, 201, result.text.slice(0, 200))
  const sent = s.submits().at(-1)!.body as ModelInvocationInput
  const messages = sent.input.messages as { content: string }[]
  assert.ok(messages[1]!.content.includes('修改要求：' + prompt + '\n上下文：'))
  const reopened = (await s.req('/revisions')).body as {
    workspace: { patchInputVersion: number; patches: { prompt: string }[] }
  }
  assert.equal(reopened.workspace.patchInputVersion, 2)
  assert.equal(reopened.workspace.patches.filter((p) => p.prompt === prompt).length, 1)
  assert.equal((await patch(prompt)).status, 200)
  assert.equal(s.submits().length, before + 1)
}
