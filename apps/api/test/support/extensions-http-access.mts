import assert from 'node:assert/strict'
import type { ExtensionHttpData } from './extensions-http-data.mts'
import {
  assertExtensionFailure,
  assertInvalidInput,
  assertWorkbenchDenied,
  discoverBody,
  discoverExtensions,
  invokeBody,
  invokeExtension,
  listExtensionOutputs,
  listOutputsBody,
} from './extensions-http-flow.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { grantEntitlement } from './permissions-http-flow.mts'

const filmGrain = { kind: 'effect', name: 'effect.film-grain', version: '1.0.0' } as const
const filmGrainInput = { videoVersionId: 'video-1', intensity: 0.5 }
const providerTarget = { kind: 'provider', name: 'model.seedance', version: '1.0.0' } as const

export async function verifyUnauthorizedScopes(ctx: FlowContext, data: ExtensionHttpData): Promise<void> {
  const icOwner = data.accounts.icOwner.cookie
  const secrets = [
    data.namespaces.ic,
    data.namespaces.cy,
    data.namespaces.multiIc,
    'media.frame-extract',
    'model.seedance',
    '扩展 CY 空间',
  ]
  const crossWorkspace = await discoverExtensions(ctx, icOwner, data.workspaces.cy, 'cy')
  assertWorkbenchDenied(crossWorkspace, secrets)
  const missing = await discoverExtensions(ctx, icOwner, 'ws_missing_ext', 'ic')
  assertWorkbenchDenied(missing, secrets)
  assert.deepEqual(crossWorkspace.body, missing.body)
  assertWorkbenchDenied(await discoverExtensions(ctx, icOwner, data.workspaces.ic, 'cy'), secrets)
  assertWorkbenchDenied(await discoverExtensions(ctx, icOwner, data.workspaces.multi, 'ic'), secrets)
  assertWorkbenchDenied(await discoverExtensions(ctx, icOwner, data.workspaces.ic, 'bad'), secrets)
  const anonymous = await discoverExtensions(ctx, undefined, data.workspaces.ic, 'ic')
  assert.equal(anonymous.status, 401)
  for (const text of secrets) assert.ok(!anonymous.text.includes(text))
  await verifyTamperedIdentityRejected(ctx, data, secrets)
}

async function verifyTamperedIdentityRejected(
  ctx: FlowContext,
  data: ExtensionHttpData,
  secrets: readonly string[],
): Promise<void> {
  const cookie = data.accounts.member.cookie
  const ws = data.workspaces.ic
  const before = await listOutputsBody(ctx, cookie, ws, 'ic')
  const injected = [
    { ownerNamespace: `ns_${'f'.repeat(32)}` },
    { workspaceId: data.workspaces.cy },
    { workbench: 'cy' },
    { role: 'owner' },
  ]
  for (const extra of injected) {
    const response = await invokeExtension(ctx, cookie, ws, 'ic', {
      target: filmGrain,
      input: filmGrainInput,
      ...extra,
    })
    assertInvalidInput(response)
    for (const value of Object.values(extra)) {
      assert.ok(!response.text.includes(String(value)))
    }
    for (const text of secrets) assert.ok(!response.text.includes(text))
  }
  const after = await listOutputsBody(ctx, cookie, ws, 'ic')
  assert.equal(after.outputs.length, before.outputs.length)
}

async function invokeFilmGrain(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<string> {
  const result = await invokeBody(ctx, cookie, workspaceId, workbench, {
    target: filmGrain,
    input: filmGrainInput,
  })
  assert.deepEqual(result.output, { videoVersionId: 'graded:video-1', effect: 'film-grain' })
  return result.outputRef.outputId
}

export async function verifyMultiWorkbenchNamespaceIsolation(
  ctx: FlowContext,
  data: ExtensionHttpData,
): Promise<void> {
  const cookie = data.accounts.multiOwner.cookie
  const ws = data.workspaces.multi
  const icId = await invokeFilmGrain(ctx, cookie, ws, 'ic')
  const cyId = await invokeFilmGrain(ctx, cookie, ws, 'cy')
  const jmId = await invokeFilmGrain(ctx, cookie, ws, 'jm')
  assert.equal(new Set([icId, cyId, jmId]).size, 3)
  const entries = await Promise.all(
    (['ic', 'cy', 'jm'] as const).map(async (workbench) => ({
      workbench,
      outputs: await listOutputsBody(ctx, cookie, ws, workbench),
    })),
  )
  for (const entry of entries) {
    assert.equal(entry.outputs.outputs.length, 1)
  }
  assert.equal(entries[0]!.outputs.outputs[0]!.outputId, icId)
  assert.equal(entries[1]!.outputs.outputs[0]!.outputId, cyId)
  assert.equal(entries[2]!.outputs.outputs[0]!.outputId, jmId)

  const forbidden = await invokeExtension(ctx, cookie, ws, 'cy', {
    target: providerTarget,
    input: { prompt: '晨光', durationSec: 5 },
  })
  assertExtensionFailure(forbidden, 403, 'EXTENSION_FORBIDDEN', [
    data.namespaces.multiCy,
    'model.seedance',
    'media.frame-extract',
  ])
  const cyOutputs = await listOutputsBody(ctx, cookie, ws, 'cy')
  assert.equal(cyOutputs.outputs.length, 1)
  assertWorkbenchDenied(await discoverExtensions(ctx, cookie, data.workspaces.ic, 'ic'), [
    data.namespaces.ic,
    data.namespaces.multiIc,
  ])
}

async function revokeEntitlement(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  workbench: string,
): Promise<void> {
  const response = await ctx.client.request(`/v1/workspaces/${workspaceId}/entitlements/${workbench}`, {
    method: 'DELETE',
    cookie,
  })
  assert.equal(response.status, 200)
  assert.deepEqual(response.body, { status: 'ok' })
}

async function verifyRevokedAccessDenied(
  ctx: FlowContext,
  data: ExtensionHttpData,
  forbidden: readonly string[],
): Promise<void> {
  const cookie = data.accounts.member.cookie
  const ws = data.workspaces.ic
  const discover = await discoverExtensions(ctx, cookie, ws, 'ic')
  const invoke = await invokeExtension(ctx, cookie, ws, 'ic', {
    target: filmGrain,
    input: filmGrainInput,
  })
  const outputs = await listExtensionOutputs(ctx, cookie, ws, 'ic')
  assertWorkbenchDenied(discover, forbidden)
  assertWorkbenchDenied(invoke, forbidden)
  assertWorkbenchDenied(outputs, forbidden)
  assert.deepEqual(discover.body, invoke.body)
  assert.deepEqual(discover.body, outputs.body)
}

export async function verifyRevocationIsolation(ctx: FlowContext, data: ExtensionHttpData): Promise<void> {
  const member = data.accounts.member.cookie
  const owner = data.accounts.icOwner.cookie
  const ws = data.workspaces.ic
  const before = await listOutputsBody(ctx, member, ws, 'ic')
  const oldIds = before.outputs.map((entry) => entry.outputId)
  assert.ok(oldIds.length > 0)
  await revokeEntitlement(ctx, owner, ws, 'ic')
  await verifyRevokedAccessDenied(ctx, data, [data.namespaces.ic, ...oldIds.map(() => 'out_')])

  const freshNamespace = await grantEntitlement(ctx, owner, ws, 'ic')
  assert.notEqual(freshNamespace, data.namespaces.ic)
  const listed = await discoverBody(ctx, member, ws, 'ic')
  assert.equal(listed.extensions.length, 4)
  const freshOutputs = await listOutputsBody(ctx, member, ws, 'ic')
  assert.deepEqual(freshOutputs.outputs, [])
  const newId = await invokeFilmGrain(ctx, member, ws, 'ic')
  assert.ok(!oldIds.includes(newId))
  const outputsAfter = await listOutputsBody(ctx, member, ws, 'ic')
  assert.deepEqual(
    outputsAfter.outputs.map((entry) => entry.outputId),
    [newId],
  )

  const removed = await ctx.client.request(`/v1/workspaces/${ws}/members/${data.accounts.member.userId}`, {
    method: 'DELETE',
    cookie: owner,
  })
  assert.equal(removed.status, 200)
  assertWorkbenchDenied(await discoverExtensions(ctx, member, ws, 'ic'), [
    freshNamespace,
    data.namespaces.ic,
    'effect.film-grain',
  ])
}
