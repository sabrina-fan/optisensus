import assert from 'node:assert/strict'
import type { Live } from './ic-hypit-media-live.mts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import { SIM005_VERSION } from './mp-005-simulator-types.mts'
import { invocationOf, submitBody } from './mp-005-test-support.mts'
import { canvasBase } from './canvas-assistant-http.mts'
import { runBody } from './canvas-assistant-suite.mts'
const name = 'hypit_media_inspect'
export async function proposeMedia(
  { h, group, post, nodeId }: Live,
  key: string,
  profileKey: string,
  input: { action: 'cut' | 'tiles'; [key: string]: unknown },
  { maxJobs, maxPages }: { maxJobs: number; maxPages: number },
) {
  const created = await post('/grants', {
    allowedTools: ['hypit_media_' + input.action],
    allowedNodeIds: [nodeId],
  })
  assert.equal(created.status, 201)
  assert.doesNotMatch(created.text, /"token"/u)
  const grantId = (created.body as { grant: { id: string } }).grant.id
  const model = h.modelSimulator
  seedLProfile(model, group.namespace, { profileKey, modelId: profileKey + '-v1' })
  const path = canvasBase(group).replace(/canvases$/u, 'models/invocations')
  const submitted = await h.context().client.request(path, {
    method: 'POST',
    cookie: group.account.cookie,
    body: submitBody('seed-' + key, { profileKey }),
  })
  const invocation = invocationOf(submitted, 202)
  const args = { ...input, nodeId }
  model.overrideNext(202, {
    contractVersion: SIM005_VERSION,
    traceId: 'trace-' + input.action,
    replayed: false,
    invocation: {
      ...invocation,
      output: { text: '', toolCalls: [{ name, id: 'call-' + input.action, arguments: args }] },
    },
  })
  const request = await post('/run', { ...runBody(grantId, profileKey), idempotencyKey: key })
  assert.equal(request.status, 200)
  const { toolResults } = request.body as { toolResults: unknown[] }
  assert.deepEqual(toolResults, [
    {
      callId: 'call-' + input.action,
      kind: 'write',
      name,
      result: { status: 'awaiting_confirmation', arguments: args, maxJobs, maxPages },
    },
  ])
  return grantId
}
