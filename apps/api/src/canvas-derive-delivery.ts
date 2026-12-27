import { isRecord } from './task-service-shared.js'
import { completePlatformWrite } from './asset-preview-write-platform.js'
import { deriveAudioTrack, deriveTrimmedMedia, type CanvasProject } from './canvas/index.js'
import { saveCanvasDerivedAsset } from './canvas-derived-asset.js'
import { invalidOutput, writeIdOf, verifiedOutput, type DeriveRuntime } from './canvas-derive-job.js'
import type { DeriveLease, DeriveUsage } from './canvas-derive-task.js'
import type { DeriveInput, DeriveResult } from './canvas-derive-types.js'
import type { ExecutionV3 } from './mp-003-contract.js'
import type { PlatformVersion } from './platform-assets.client.js'
import type { TaskRecord } from './task-records.js'

function ids(task: TaskRecord) {
  return { nodeId: 'derived-' + task.id, edgeId: 'edge-' + task.id }
}

function receiptOf(task: TaskRecord) {
  const value = task.outputJson
  if (!value || typeof value !== 'object' || !('versionId' in value) || typeof value.versionId !== 'string')
    return
  if (!('sha256' in value) || typeof value.sha256 !== 'string') return
  return { versionId: value.versionId, sha256: value.sha256 }
}

function verifiedBinding(input: DeriveInput, canvas: CanvasProject, task: TaskRecord) {
  const receipt = receiptOf(task)
  if (!receipt || canvas.version !== input.body.expectedVersion + 1) return
  const derived = ids(task)
  const node = canvas.document.nodes.find((n) => n.id === derived.nodeId)
  if (!node) return
  const ref = node.metadata.assetReference
  if (!isRecord(ref) || typeof ref.assetId !== 'string') return
  if (ref.versionId !== receipt.versionId || node.metadata.derivedKind !== input.body.operation) return
  return { receipt, derived, node, ref, assetId: ref.assetId }
}

export async function delivered(input: DeriveInput, canvas: CanvasProject, task: TaskRecord) {
  const bound = verifiedBinding(input, canvas, task)
  if (!bound) return
  const { receipt, derived, node, ref, assetId } = bound
  if (
    !canvas.document.edges.some(
      (e) =>
        e.id === derived.edgeId && e.fromNodeId === input.body.sourceNodeId && e.toNodeId === derived.nodeId,
    )
  )
    return
  const { workspaceId, ownerNamespace } = input.scope
  const active = await input.assetStore.referenceFor(canvas.id, assetId, workspaceId, ownerNamespace)
  if (
    active?.state !== 'active' ||
    active.id !== ref.referenceId ||
    active.platformVersionId !== receipt.versionId
  )
    return
  if (active.holderId !== `canvas-derived:${canvas.id}:${derived.nodeId}`) return
  const media = canvas.document.media.find((m) => m.storageKey === node.metadata.storageKey)
  if (media?.sha256 !== receipt.sha256) return
  return { status: 'ok', canvas, derived } as const
}

function append(input: DeriveInput, canvas: CanvasProject, task: TaskRecord, version: PlatformVersion) {
  const { body } = input
  const video = body.operation === 'video-trim'
  const base = {
    ...ids(task),
    sourceNodeId: body.sourceNodeId,
    title: version.fileName,
    media: {
      storageKey: (video ? 'video:' : 'audio:') + task.id,
      path: 'derived/' + task.id + (video ? '.mp4' : '.wav'),
      mimeType: version.contentType,
      bytes: version.byteSize,
      sha256: version.sha256,
    },
  }
  if (body.operation === 'audio-extract') return deriveAudioTrack(canvas.document, base)
  const trim = { start: body.startMs / 1000, end: body.endMs / 1000 }
  // 中台已按原轨 PTS 核准源尾。这里只提供已证实可达的上界，不从平均帧率推帧号。
  return deriveTrimmedMedia(canvas.document, {
    ...base,
    kind: video ? 'video' : 'audio',
    trim,
    duration: trim.end,
    ...(video ? { vfr: true } : {}),
  })
}

export type Delivery = {
  input: DeriveInput
  runtime: DeriveRuntime
  canvas: CanvasProject
  lease: DeriveLease
  execution: ExecutionV3
  usage: DeriveUsage | undefined
}

async function finishWrite({ input, runtime, lease, execution }: Delivery) {
  const { task } = lease
  const { platform, caller } = runtime
  const writeId = writeIdOf(task)
  const output = verifiedOutput(input.body, task, execution)
  if (output.objectVersion !== writeId) return invalidOutput()
  const receipt = receiptOf(task)
  const version = receipt
    ? await platform.getVersion(caller, receipt.versionId)
    : (
        await completePlatformWrite(platform, caller, writeId, {
          sha256: output.sha256,
          fileName: input.body.operation + '.' + output.format,
        })
      ).version
  if (
    version.status !== 'ready' ||
    version.sha256 !== output.sha256 ||
    version.byteSize !== output.byteSize ||
    version.contentType !== output.contentType ||
    !(Date.parse(version.retentionUntil) > Date.now())
  )
    return invalidOutput()
  if (!receipt)
    await lease.update({
      outputJson: { writeId, ...ids(task), versionId: version.versionId, sha256: version.sha256 },
    })
  return { version, output }
}

export async function settleDelivery(lease: DeriveLease, usage: DeriveUsage | undefined) {
  await lease.update(
    { status: 'succeeded', submissionUnknown: false, progress: 100, terminalAt: new Date() },
    usage,
  )
}

export async function deliver(context: Delivery): Promise<DeriveResult> {
  const { input, lease, usage } = context
  const { version, output } = await finishWrite(context)
  const { document, node } = append(input, context.canvas, lease.task, version)
  // 保留实际输出时基，不能以所选区间时长替代 VFR 产物的展示时长。
  const { durationPts, timeBaseNumerator, timeBaseDenominator } = output
  Object.assign(node.metadata, {
    sourceAssetVersionId: lease.task.sourceVersionId,
    sourceSha256: lease.task.sourceSha256,
    derivedAssetVersionId: version.versionId,
    outputSha256: version.sha256,
    durationPts,
    timeBaseNumerator,
    timeBaseDenominator,
    durationSeconds: (durationPts * timeBaseNumerator) / timeBaseDenominator,
    ...(output.width === undefined ? {} : { width: output.width, height: output.height }),
  })
  const derived = ids(lease.task)
  await lease.fence()
  const { scope, store, assetStore, platform, canvasId, reauthorize } = input
  const canvas = await saveCanvasDerivedAsset({
    scope,
    store,
    assetStore,
    platform,
    canvasId,
    reauthorize,
    expectedVersion: input.body.expectedVersion,
    document,
    nodeId: derived.nodeId,
    version,
  })
  await settleDelivery(lease, usage)
  return { status: 'ok', canvas, derived }
}
