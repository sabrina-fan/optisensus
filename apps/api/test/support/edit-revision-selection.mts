import assert from 'node:assert/strict'
import type { ModelInvocationInput } from '../../src/mp-005-contract.ts'
import { seedLProfile } from './mp-005-l-fixtures.mts'
import type { Mp005Simulator } from './mp-005-simulator.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { RevTarget } from './edit-revision-http-flow.mts'

export async function checkPatchSelection(
  s: {
    target: RevTarget
    ctx: PermissionContext
    base: { profileKey: string }
    submits: () => Mp005Simulator['requests']
    req: (path: string, body?: unknown) => Promise<ApiResponse>
  },
  sim: Mp005Simulator,
) {
  const { group } = s.target
  const profileKey = seedSelectedPatchModel(sim, group.namespace)
  const root = `/v1/workbench/workspaces/${group.workspaceId}/workbenches/cy/models`
  const defaults = { reasoning_effort: 'xhigh', temperature: 0 }
  const select = async (defaultParameters: typeof defaults) => {
    const result = await s.ctx.client.request(root + '/selections/recipe.patch', {
      method: 'PUT',
      cookie: group.account.cookie,
      body: { profileKey, defaultParameters },
    })
    assert.equal(result.status, 200, result.text)
  }
  await select(defaults)
  const generate = (idempotencyKey: string, extra = {}) =>
    s.req('/patches/generate', {
      ...s.base,
      profileKey,
      parameters: undefined,
      expectedFlowVersion: 3,
      idempotencyKey,
      ...extra,
    })
  const last = () => s.submits().at(-1)!.body as ModelInvocationInput
  const result = await generate('selected-defaults')
  assert.equal(result.status, 201, result.text)
  assert.deepEqual(last().parameters, defaults)
  const afterFirst = s.submits().length
  assert.equal((await generate('selected-defaults')).status, 200)
  assert.equal(s.submits().length, afterFirst)
  const once = await generate('selected-once', { parameters: { reasoning_effort: 'low' } })
  assert.equal(once.status, 201, once.text)
  assert.deepEqual(last().parameters, { reasoning_effort: 'low', temperature: 0 })
  const other = await generate('other-model', { profileKey: s.base.profileKey })
  assert.equal(other.status, 201, other.text)
  assert.equal(last().profileKey, s.base.profileKey)
  assert.deepEqual(last().parameters, {})
  await select({ ...defaults, temperature: 0.5 })
  assert.equal((await generate('selected-defaults')).status, 409)
  assert.equal(s.submits().length, afterFirst + 2)
  const workspace = (await s.req('/revisions')).body as { workspace: { selectedPatchProfileKey: string } }
  assert.equal(workspace.workspace.selectedPatchProfileKey, profileKey)
}

function seedSelectedPatchModel(sim: Mp005Simulator, namespace: string) {
  const profileKey = 'recipe-patch-selected'
  seedLProfile(sim, namespace, {
    profileKey,
    purpose: 'recipe.patch',
    modelId: 'vendor-recipe-patch-selected',
    parameters: {
      reasoning_effort: { type: 'enum', enum: ['low', 'xhigh'] },
      temperature: { type: 'number', min: 0, max: 2 },
    },
  })
  sim.publish(namespace, profileKey, {})
  return profileKey
}
