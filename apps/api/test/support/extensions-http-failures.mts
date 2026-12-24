import assert from 'node:assert/strict'
import type { ExtensionHttpData } from './extensions-http-data.mts'
import {
  assertExtensionFailure,
  assertInvalidInput,
  discoverExtensions,
  invokeBody,
  invokeExtension,
  listOutputsBody,
  upgradeExtensionLock,
} from './extensions-http-flow.mts'
import type { FlowContext } from './identity-http-fixtures.mts'

const filmGrain = { kind: 'effect', name: 'effect.film-grain', version: '1.0.0' } as const
const filmGrainInput = { videoVersionId: 'video-old', intensity: 0.5 }
const exporter = { kind: 'exporter', name: 'exporter.mp4', version: '1.0.0' } as const
const exporterInput = { timelineId: 'tl-history', format: 'mp4' }

type FailureScope = {
  ctx: FlowContext
  cookie: string
  workspaceId: string
  secrets: readonly string[]
}

function failureScope(ctx: FlowContext, data: ExtensionHttpData): FailureScope {
  return {
    ctx,
    cookie: data.accounts.failureOwner.cookie,
    workspaceId: data.workspaces.failure,
    secrets: [data.namespaces.failureIc, data.accounts.failureOwner.userId, '扩展失败语义空间', 'ns_'],
  }
}

async function assertMalformedInvokesRejected(scope: FailureScope): Promise<void> {
  const bodies: readonly unknown[] = [
    null,
    [],
    {},
    { target: filmGrain },
    { target: filmGrain, input: filmGrainInput, extra: true },
    { target: { kind: 'effect', name: 'effect.film-grain' }, input: filmGrainInput },
    { target: filmGrain, input: filmGrainInput, taskId: '' },
    { target: { kind: 'unknown', name: 'effect.film-grain', version: '1.0.0' }, input: filmGrainInput },
  ]
  for (const body of bodies) {
    const response = await invokeExtension(scope.ctx, scope.cookie, scope.workspaceId, 'ic', body)
    assertInvalidInput(response)
    for (const text of scope.secrets) assert.ok(!response.text.includes(text), `响应泄露 ${text}`)
  }
}

async function assertInvalidQueriesRejected(scope: FailureScope): Promise<void> {
  const badVersion = await discoverExtensions(scope.ctx, scope.cookie, scope.workspaceId, 'ic', {
    version: 'bad',
  })
  assertExtensionFailure(badVersion, 400, 'EXTENSION_VERSION_INVALID', scope.secrets)
  assertInvalidInput(
    await discoverExtensions(scope.ctx, scope.cookie, scope.workspaceId, 'ic', {
      ownerNamespace: scope.workspaceId,
    }),
  )
}

async function assertInvalidExtensionCallsRejected(scope: FailureScope): Promise<void> {
  const { ctx, cookie, workspaceId } = scope
  const inputInvalid = await invokeExtension(ctx, cookie, workspaceId, 'ic', {
    target: filmGrain,
    input: { videoVersionId: 42, intensity: 0.5, extra: true },
  })
  assertExtensionFailure(inputInvalid, 400, 'EXTENSION_INPUT_INVALID', [
    ...scope.secrets,
    'videoVersionId',
    'extra',
    'issues',
  ])

  const inputMismatch = await invokeExtension(ctx, cookie, workspaceId, 'ic', {
    target: filmGrain,
    input: filmGrainInput,
    inputType: 'audio',
  })
  assertExtensionFailure(inputMismatch, 400, 'EXTENSION_IO_MISMATCH', [
    ...scope.secrets,
    'audio',
    'supported',
  ])
  const outputMismatch = await invokeExtension(ctx, cookie, workspaceId, 'ic', {
    target: filmGrain,
    input: filmGrainInput,
    outputType: 'audio',
  })
  assertExtensionFailure(outputMismatch, 400, 'EXTENSION_IO_MISMATCH', [
    ...scope.secrets,
    'audio',
    'supported',
  ])

  const missingExtension = await invokeExtension(ctx, cookie, workspaceId, 'ic', {
    target: { kind: 'exporter', name: 'exporter.missing', version: '1.0.0' },
    input: exporterInput,
  })
  assertExtensionFailure(missingExtension, 404, 'EXTENSION_NOT_FOUND', [
    ...scope.secrets,
    'effect.film-grain',
    'media.frame-extract',
    'model.seedance',
  ])
  const missingVersion = await invokeExtension(ctx, cookie, workspaceId, 'ic', {
    target: { ...exporter, version: '1.3.0' },
    input: exporterInput,
  })
  assertExtensionFailure(missingVersion, 404, 'EXTENSION_VERSION_NOT_FOUND', [
    ...scope.secrets,
    '1.0.0',
    'available',
    'issues',
  ])
}

export async function verifyInvalidCallsRejectedAndDesensitized(
  ctx: FlowContext,
  data: ExtensionHttpData,
): Promise<void> {
  const scope = failureScope(ctx, data)
  const before = await listOutputsBody(ctx, scope.cookie, scope.workspaceId, 'ic')
  await assertMalformedInvokesRejected(scope)
  await assertInvalidQueriesRejected(scope)
  await assertInvalidExtensionCallsRejected(scope)
  const after = await listOutputsBody(ctx, scope.cookie, scope.workspaceId, 'ic')
  assert.deepEqual(after.outputs, before.outputs)
}

async function assertUpgradeFailures(scope: FailureScope): Promise<void> {
  const { ctx, cookie, workspaceId } = scope
  const incompatible = await upgradeExtensionLock(ctx, cookie, workspaceId, 'ic', {
    lock: exporter,
    targetVersion: '2.0.0',
  })
  assertExtensionFailure(incompatible, 409, 'EXTENSION_INCOMPATIBLE', scope.secrets)

  const missingVersion = await upgradeExtensionLock(ctx, cookie, workspaceId, 'ic', {
    lock: exporter,
    targetVersion: '1.2.0',
  })
  assertExtensionFailure(missingVersion, 404, 'EXTENSION_VERSION_NOT_FOUND', [
    ...scope.secrets,
    '1.0.0',
    'available',
  ])

  const invalidVersion = await upgradeExtensionLock(ctx, cookie, workspaceId, 'ic', {
    lock: exporter,
    targetVersion: '2',
  })
  assertExtensionFailure(invalidVersion, 400, 'EXTENSION_VERSION_INVALID', scope.secrets)

  assertInvalidInput(await upgradeExtensionLock(ctx, cookie, workspaceId, 'ic', { lock: exporter }))
  assertInvalidInput(
    await upgradeExtensionLock(ctx, cookie, workspaceId, 'ic', {
      lock: exporter,
      targetVersion: '1.0.0',
      extra: true,
    }),
  )
}

export async function verifyIncompatibleUpgradeKeepsHistoricalExecution(
  ctx: FlowContext,
  data: ExtensionHttpData,
): Promise<void> {
  const scope = failureScope(ctx, data)
  const { ctx: flow, cookie, workspaceId } = scope
  const first = await invokeBody(ctx, cookie, workspaceId, 'ic', {
    target: exporter,
    input: exporterInput,
  })
  assert.deepEqual(first.output, { artifactId: 'artifact:tl-history:mp4', format: 'mp4' })

  const compatible = await upgradeExtensionLock(ctx, cookie, workspaceId, 'ic', {
    lock: exporter,
    targetVersion: '1.0.0',
  })
  assert.equal(compatible.status, 200)
  assert.deepEqual(compatible.body, { status: 'ok', lock: exporter })

  await assertUpgradeFailures(scope)

  const historical = await invokeBody(flow, cookie, workspaceId, 'ic', {
    target: exporter,
    input: exporterInput,
  })
  assert.deepEqual(historical.output, { artifactId: 'artifact:tl-history:mp4', format: 'mp4' })
  assert.notEqual(historical.outputRef.outputId, first.outputRef.outputId)

  const outputs = await listOutputsBody(flow, cookie, workspaceId, 'ic')
  const ids = outputs.outputs.map((entry) => entry.outputId)
  assert.ok(ids.includes(first.outputRef.outputId))
  assert.ok(ids.includes(historical.outputRef.outputId))
}
