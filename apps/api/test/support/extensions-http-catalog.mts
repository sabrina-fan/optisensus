import assert from 'node:assert/strict'
import type { ExtensionHttpData } from './extensions-http-data.mts'
import {
  assertDescriptorsExposeMetadataOnly,
  assertExtensionFailure,
  assertInvalidInput,
  assertRoleDenied,
  discoverBody,
  discoverExtensions,
  exampleNames,
  invokeBody,
  invokeExtension,
  listExtensionOutputs,
  listOutputsBody,
  namesOf,
  versionsOf,
  type ExtensionListBody,
} from './extensions-http-flow.mts'
import type { FlowContext } from './identity-http-fixtures.mts'

const cyNames = ['media.frame-extract', 'effect.film-grain', 'exporter.mp4']

function assertWorkbenchList(
  body: ExtensionListBody,
  workbench: string,
  expectedNames: readonly string[],
): void {
  assert.equal(body.status, 'ok')
  assert.equal(body.workbench, workbench)
  assert.equal(body.role, 'owner')
  assert.equal(body.canWrite, true)
  assert.deepEqual(namesOf(body), expectedNames)
  assertDescriptorsExposeMetadataOnly(body)
  for (const descriptor of body.extensions) {
    assert.ok(descriptor.workbenches.includes(workbench))
  }
}

export async function verifySingleWorkbenchDiscovery(
  ctx: FlowContext,
  data: ExtensionHttpData,
): Promise<void> {
  const ic = await discoverBody(ctx, data.accounts.icOwner.cookie, data.workspaces.ic, 'ic')
  const cy = await discoverBody(ctx, data.accounts.cyOwner.cookie, data.workspaces.cy, 'cy')
  const jm = await discoverBody(ctx, data.accounts.jmOwner.cookie, data.workspaces.jm, 'jm')
  assertWorkbenchList(ic, 'ic', exampleNames)
  assertWorkbenchList(cy, 'cy', cyNames)
  assertWorkbenchList(jm, 'jm', exampleNames)
}

export async function verifyMultiWorkbenchDiscovery(
  ctx: FlowContext,
  data: ExtensionHttpData,
): Promise<void> {
  const cookie = data.accounts.multiOwner.cookie
  const ic = await discoverBody(ctx, cookie, data.workspaces.multi, 'ic')
  const cy = await discoverBody(ctx, cookie, data.workspaces.multi, 'cy')
  const jm = await discoverBody(ctx, cookie, data.workspaces.multi, 'jm')
  assertWorkbenchList(ic, 'ic', exampleNames)
  assertWorkbenchList(cy, 'cy', cyNames)
  assertWorkbenchList(jm, 'jm', exampleNames)
}

export async function verifyDiscoveryFilters(ctx: FlowContext, data: ExtensionHttpData): Promise<void> {
  const cookie = data.accounts.icOwner.cookie
  const ws = data.workspaces.ic
  const node = await discoverBody(ctx, cookie, ws, 'ic', {
    kind: 'node',
    inputType: 'video',
    outputType: 'image',
  })
  assert.deepEqual(namesOf(node), ['media.frame-extract'])
  const provider = await discoverBody(ctx, cookie, ws, 'ic', {
    kind: 'provider',
    inputType: 'generation.request',
    outputType: 'generation.result',
  })
  assert.deepEqual(namesOf(provider), ['model.seedance'])
  const exporter = await discoverBody(ctx, cookie, ws, 'ic', {
    kind: 'exporter',
    inputType: 'timeline',
    outputType: 'video/webm',
  })
  assert.deepEqual(namesOf(exporter), ['exporter.mp4'])
  assert.deepEqual(versionsOf(exporter, 'exporter.mp4'), ['1.0.0'])
  const compatible = await discoverBody(ctx, cookie, ws, 'ic', { compatibleWith: '1.0.0' })
  assert.equal(compatible.extensions.length, 4)
  const pinned = await discoverBody(ctx, cookie, ws, 'ic', { version: '1.0.0' })
  assert.equal(pinned.extensions.length, 4)
  const absent = await discoverBody(ctx, cookie, ws, 'ic', {
    inputType: 'audio',
    outputType: 'video',
  })
  assert.deepEqual(absent.extensions, [])
  assertInvalidInput(await discoverExtensions(ctx, cookie, ws, 'ic', { kind: 'unknown' }))
  assertInvalidInput(await discoverExtensions(ctx, cookie, ws, 'ic', { resourceClass: 'unknown' }))
  assertExtensionFailure(
    await discoverExtensions(ctx, cookie, ws, 'ic', { version: 'bad' }),
    400,
    'EXTENSION_VERSION_INVALID',
  )
  assertInvalidInput(await discoverExtensions(ctx, cookie, ws, 'ic', { ownerNamespace: data.namespaces.ic }))
}

export async function verifyViewerCannotDiscoverOrExecute(
  ctx: FlowContext,
  data: ExtensionHttpData,
): Promise<void> {
  const cookie = data.accounts.viewer.cookie
  const ws = data.workspaces.ic
  const listed = await discoverBody(ctx, cookie, ws, 'ic')
  assert.equal(listed.role, 'viewer')
  assert.equal(listed.canWrite, false)
  assert.deepEqual(listed.extensions, [])
  const forbidden = [data.namespaces.ic, 'effect.film-grain', 'media.frame-extract']
  const invoked = await invokeExtension(ctx, cookie, ws, 'ic', {
    target: { kind: 'effect', name: 'effect.film-grain', version: '1.0.0' },
    input: { videoVersionId: 'video-1', intensity: 0.5 },
  })
  assertExtensionFailure(invoked, 403, 'EXTENSION_FORBIDDEN', forbidden)
  assertRoleDenied(await listExtensionOutputs(ctx, cookie, ws, 'ic'), forbidden)
  const upgraded = await ctx.client.request(
    `/v1/workbench/workspaces/${ws}/workbenches/ic/extensions/locks/upgrade`,
    {
      method: 'POST',
      cookie,
      body: {
        lock: { kind: 'exporter', name: 'exporter.mp4', version: '1.0.0' },
        targetVersion: '1.0.0',
      },
    },
  )
  assertRoleDenied(upgraded, forbidden)
}

const exampleInvocations = [
  {
    target: { kind: 'node', name: 'media.frame-extract', version: '1.0.0' },
    input: { videoVersionId: 'vid-1', atMs: 1200 },
    output: { frameVersionId: 'frame:vid-1:1200', atMs: 1200 },
  },
  {
    target: { kind: 'provider', name: 'model.seedance', version: '1.0.0' },
    input: { prompt: '晨光', durationSec: 5 },
    output: { taskId: 'seedance:5', status: 'queued' },
  },
  {
    target: { kind: 'effect', name: 'effect.film-grain', version: '1.0.0' },
    input: { videoVersionId: 'vid-1', intensity: 0.5 },
    output: { videoVersionId: 'graded:vid-1', effect: 'film-grain' },
  },
  {
    target: { kind: 'exporter', name: 'exporter.mp4', version: '1.0.0' },
    input: { timelineId: 'tl-1', format: 'mp4' },
    output: { artifactId: 'artifact:tl-1:mp4', format: 'mp4' },
  },
] as const

export async function verifyExampleExecution(ctx: FlowContext, data: ExtensionHttpData): Promise<void> {
  const cookie = data.accounts.member.cookie
  const ws = data.workspaces.ic
  const outputIds: string[] = []
  for (const example of exampleInvocations) {
    const result = await invokeBody(ctx, cookie, ws, 'ic', {
      target: example.target,
      input: example.input,
    })
    assert.equal(result.status, 'ok')
    assert.equal(result.extension.name, example.target.name)
    assert.equal(result.extension.version, '1.0.0')
    assert.deepEqual(result.output, example.output)
    assert.match(result.outputRef.outputId, /^out_/u)
    outputIds.push(result.outputRef.outputId)
  }
  assert.equal(new Set(outputIds).size, outputIds.length)
  const outputs = await listOutputsBody(ctx, cookie, ws, 'ic')
  assert.equal(outputs.outputs.length, 4)
  const otherWorkspaceOutputs = await listOutputsBody(
    ctx,
    data.accounts.cyOwner.cookie,
    data.workspaces.cy,
    'cy',
  )
  assert.deepEqual(otherWorkspaceOutputs.outputs, [])
}
