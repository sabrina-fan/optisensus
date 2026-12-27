import { renderEditor, type EditorAccess } from './edit-approval-editor.js'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { AnimationRenderService } from './animation-render.service.js'
import { sha256Hex } from './animation/verify.js'
import { checkLink, originalBytes, type OriginalAccess } from './edit-approval-original.js'
import { activeScreenshotApprovalOf } from './edit-approval/approvals.js'
import { artifactFromRender } from './edit-approval/artifacts.js'
import { composeOriginal } from './edit-approval-original-compose.js'
import { EditApprovalError } from './edit-approval/errors.js'
import type {
  OriginalBinding,
  EditFlowSnapshot,
  LockedScreenshotSnapshot,
  RenderArtifact,
} from './edit-approval/types.js'
import type { CardLayout } from './render/card-layout.js'

type ProjectRender = {
  access: OriginalAccess & EditorAccess
  renders: AnimationRenderService
  snapshot: LockedScreenshotSnapshot
  flow: EditFlowSnapshot
  layout: CardLayout | undefined
  mode: 'sample' | 'final'
  approval?: { approvalId: string; approvedByUserId: string } | undefined
}

function mismatch(): never {
  throw new EditApprovalError('EDIT_APPROVAL_RENDER_FAILED', '原片工程与已确认的版本不一致')
}

async function readArtifact(access: OriginalAccess, artifact: RenderArtifact) {
  const { platform, scope } = access
  const bytes = await platform
    .downloadOutput(platform.callerOf(scope), artifact.outputVersionId)
    .catch(mismatch)
  if (bytes.length !== artifact.outputBytes || sha256Hex(bytes) !== artifact.outputSha256) mismatch()
  return bytes
}

async function approvedSample(input: ProjectRender) {
  const { flow, snapshot, access } = input
  const sample = flow.state.sample
  const lock = activeScreenshotApprovalOf(flow.state)
  if (
    !input.approval ||
    !sample ||
    !lock ||
    lock.sampleRenderId !== sample.renderId ||
    lock.sampleOutputSha256 !== sample.outputSha256
  )
    mismatch()
  if (
    sample.screenshotSnapshotDigest !== snapshot.digest ||
    sample.snapshotDigest !== snapshot.binding.animationSnapshotDigest
  )
    mismatch()
  return readArtifact(access, sample)
}

async function prepareSource(input: ProjectRender, binding: OriginalBinding) {
  const raw = await originalBytes(input.access, binding)
  if (binding.version === 1) return { source: raw, subtitleSrt: undefined }
  const editor = await renderEditor(input.access, binding, raw)
  if (input.mode === 'final' && input.flow.state.sample?.subtitleSrt !== editor.sampleSrt) mismatch()
  return { source: editor.source, subtitleSrt: input.mode === 'sample' ? editor.sampleSrt : editor.finalSrt }
}

async function generate(input: ProjectRender) {
  const { access, layout, mode, snapshot, renders } = input
  const binding = snapshot.binding.original
  if (
    !binding ||
    !layout ||
    !isDeepStrictEqual(binding.timeline, snapshot.timeline) ||
    !isDeepStrictEqual(binding.sampleRange, snapshot.sampleRange)
  )
    mismatch()
  await checkLink(access, binding)
  const approved = mode === 'final' ? await approvedSample(input) : undefined
  const { source, subtitleSrt } = await prepareSource(input, binding)
  const layer = await renders.renderLayer(
    access.scope,
    snapshot.binding.animationSnapshotId,
    'preview',
    layout,
  )
  if (layer.plan.snapshotDigest !== snapshot.binding.animationSnapshotDigest) mismatch()
  const result = await composeOriginal({
    binding,
    source,
    card: layer.rendered.outputBytes,
    cardSeconds: layer.plan.payload.timeline.durationSeconds,
    ...(approved ? { approved } : {}),
  })
  await checkLink(access, binding)
  return { ...result, subtitleSrt }
}

export async function renderOriginal(input: ProjectRender) {
  const { access, mode, snapshot, flow, approval } = input
  const { platform, scope } = access
  const { bytes, output, subtitleSrt } = await generate(input)
  const id = 'cyo_' + randomUUID()
  const fileName = 'original-' + mode + '.mp4'
  const caller = platform.callerOf(scope)
  const uploaded = await platform.uploadOutput(caller, bytes, fileName)
  const outputVersionId = uploaded.version.versionId
  const record = {
    id,
    outputVersionId,
    outputBytes: bytes.length,
    outputSha256: sha256Hex(bytes),
    fileName,
    manifest: { output },
    createdAt: new Date().toISOString(),
    verification: {
      ok: true,
      checks: { timeline: true, voice: true, layer: true, ...(approval ? { approvedSection: true } : {}) },
      failures: [],
    },
  }
  const artifact = artifactFromRender(record, {
    snapshotDigest: snapshot.binding.animationSnapshotDigest,
    screenshotSnapshotDigest: snapshot.digest,
    flowVersion: flow.version,
    actorUserId: scope.userId,
    approvalId: approval?.approvalId ?? null,
    approvedByUserId: approval?.approvedByUserId ?? null,
  })
  if (subtitleSrt !== undefined) artifact.subtitleSrt = subtitleSrt
  await readArtifact(access, artifact)
  if (!snapshot.binding.original) mismatch()
  await checkLink(access, snapshot.binding.original)
  return artifact
}
