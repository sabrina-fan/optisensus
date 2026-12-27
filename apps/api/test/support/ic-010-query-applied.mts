import { SIM005_VERSION } from './mp-005-simulator-types.mts'
import assert from 'node:assert/strict'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import { invocationOf, submitBody } from './mp-005-test-support.mts'
import type { GenerationFixture } from './mp-005-generation-flow.mts'
import { createGrant, runAssistant } from './canvas-assistant-http.mts'
import { runBody } from './canvas-assistant-suite.mts'

const allowedTools = ['get_generation_task', 'get_media_task_status']
const profileKey = 'query-tasks'

export async function readApplied(
  { harness: h, sc, ns }: GenerationFixture,
  canvasId: string,
  nodeId: string,
  expected: Record<string, unknown>,
) {
  const sim = h.simulator
  seedLProfile(sim, ns, { profileKey, modelId: 'canvas-task-pair' })
  const { grant } = await createGrant(h, sc, canvasId, { allowedTools, allowedNodeIds: [nodeId] })
  const stub = await h.api(sc, '/invocations', {
    method: 'POST',
    body: submitBody('stub-read-' + canvasId, { profileKey }),
  })
  const toolCalls = allowedTools.map((name) => ({ name, id: name, arguments: { nodeId } }))
  sim.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-read',
    replayed: false,
    invocation: { ...invocationOf(stub, 202), output: { text: '', toolCalls } },
  })
  const read = () =>
    runAssistant(h, sc, canvasId, {
      ...runBody(grant.id, profileKey),
      selectedNodeIds: [nodeId],
      idempotencyKey: 'applied-task-query',
    })
  const response = await read()
  assert.equal(response.status, 200, response.text)
  const { toolResults } = response.body as { toolResults: { name: string; result: unknown }[] }
  assert.deepEqual(
    toolResults.map((r) => r.name),
    allowedTools,
  )
  for (const result of toolResults) {
    assert.deepEqual(result.result, { ok: true, type: 'image', nodeId, ...expected })
  }
  assert.deepEqual((await read()).body, response.body)
  return read
}
