import { readFileSync } from 'node:fs'
import {
  appendMissingMarkers,
  assertNoForbiddenShellInPrompt,
  assertRevisionFresh,
  checkAnnotationVersionConflict,
  computeRecipePatchDiff,
  parseRecipePatchOutput,
  prepareAnnotationAttachments,
  removeAttachmentFromAnnotation,
} from '../../../apps/api/src/edit-revision/index.ts'
import { EditRevisionError } from '../../../apps/api/src/edit-revision/errors.ts'
import type {
  AnnotationAttachmentInput,
  EditAnnotationRecord,
  RevisionRecipeSnapshot,
} from '../../../apps/api/src/edit-revision/types.ts'
import { parseFrameAttachments } from '../../../apps/api/src/frame-attachments.ts'
import { displayOf } from '../../../apps/api/src/frame-readiness.ts'
import {
  savedSecondsOfPoint,
  secondsToPoint,
  type StudioProbeTiming,
} from '../../../apps/web/lib/frame-studio-rational.ts'
import { resolveProbePoint } from '../../../apps/web/lib/frame-studio-frame-table.ts'

function runFramePointMapCase(input: Record<string, unknown>): unknown {
  const probe = input.probe as StudioProbeTiming
  const requests = input.requests as string[]
  return requests.map((seconds) => {
    const point = secondsToPoint(seconds, probe)
    if (!point.ok) return { seconds, ok: false, code: point.code }
    const resolved = resolveProbePoint(probe, point.point)
    if (!resolved.ok) return { seconds, ok: false, code: resolved.code }
    return {
      seconds,
      ok: true,
      frameIndex: resolved.frameIndex,
      frameStartPts: resolved.frameStartPts,
      frameEndPts: resolved.frameEndPts,
      savedSeconds: savedSecondsOfPoint(point.point),
    }
  })
}

function runFrameDisplaysCase(input: Record<string, unknown>): unknown {
  const probes = input.probes as { width: number; height: number; rotation: 0 | 90 | 180 | 270 }[]
  return probes.map((probe) => displayOf(probe))
}

function runFrameAttachmentValidateCase(input: Record<string, unknown>): unknown {
  const result = parseFrameAttachments(
    input.attachments,
    input.context as unknown as Parameters<typeof parseFrameAttachments>[1],
  )
  if (!result.ok) return result
  return {
    ok: true,
    attachments: result.attachments.map((item) => ({
      sequence: item.sequence,
      savedSeconds: item.savedSeconds,
      marker: item.marker,
      label: item.label,
      width: item.width,
      height: item.height,
      contentType: item.contentType,
    })),
  }
}

function runAnnotationRemoveCase(input: Record<string, unknown>): unknown {
  const attachments = prepareAnnotationAttachments(
    input.attachments as AnnotationAttachmentInput[],
    String(input.currentTargetVersionId),
  )
  const annotation: EditAnnotationRecord = {
    id: 'ean-sample',
    scope: { workspaceId: 'ws', ownerNamespace: 'ns', workbench: 'cy', projectId: 'p' },
    editFlowId: 'eda',
    targetRevision: 1,
    targetFlowVersion: 1,
    targetSnapshotId: 'ans',
    targetSnapshotDigest: 'a'.repeat(64),
    body: String(input.body),
    attachments,
    historicalOnly: attachments.some((item) => item.isHistorical),
    conflictResolution: null,
    status: 'active',
    createdByUserId: 'u',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedByUserId: 'u',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
  const next = removeAttachmentFromAnnotation(annotation, String(input.removeId))
  return {
    markers: next.attachments.map((item) => item.marker),
    historicalOnly: next.historicalOnly,
    body: next.body,
  }
}

function runAnnotationBindCase(input: Record<string, unknown>): unknown {
  const attachments = prepareAnnotationAttachments(
    input.attachments as AnnotationAttachmentInput[],
    String(input.currentTargetVersionId),
  )
  return {
    markers: attachments.map((item) => item.marker),
    historicalOnly: attachments.some((item) => item.isHistorical),
    body: appendMissingMarkers(String(input.body), attachments),
  }
}

function runCase(input: Record<string, unknown>): unknown {
  const kind = input.kind
  if (kind === 'frame_point_map') return runFramePointMapCase(input)
  if (kind === 'frame_displays') return runFrameDisplaysCase(input)
  if (kind === 'frame_attachment_validate') return runFrameAttachmentValidateCase(input)
  if (kind === 'annotation_bind') return runAnnotationBindCase(input)
  if (kind === 'annotation_conflict') {
    return checkAnnotationVersionConflict({
      targetRevision: Number(input.targetRevision),
      targetFlowVersion: Number(input.targetFlowVersion),
      currentRevision: Number(input.currentRevision),
      currentFlowVersion: Number(input.currentFlowVersion),
      hasHistoricalAttachment: Boolean(input.hasHistoricalAttachment),
    })
  }
  if (kind === 'annotation_remove') return runAnnotationRemoveCase(input)
  if (kind === 'patch_shell_check') {
    assertNoForbiddenShellInPrompt(String(input.prompt))
    return { ok: true }
  }
  if (kind === 'patch_diff') {
    const parsed = parseRecipePatchOutput(input.output)
    return {
      summary: parsed.summary,
      diff: computeRecipePatchDiff(input.base as RevisionRecipeSnapshot, parsed.operations),
    }
  }
  if (kind === 'revision_freshness') {
    assertRevisionFresh(
      { revision: Number(input.currentRevision), flowVersion: Number(input.currentFlowVersion) },
      {
        expectedRevision: Number(input.expectedRevision),
        expectedFlowVersion: Number(input.expectedFlowVersion),
      },
    )
    return { ok: true }
  }
  throw new Error(`UNKNOWN_CASE_KIND:${String(kind)}`)
}

const inputs = JSON.parse(readFileSync(0, 'utf8')) as Record<string, unknown>[]
const results = inputs.map((item) => {
  try {
    return { value: runCase(item) }
  } catch (error) {
    if (error instanceof EditRevisionError) return { error: error.code }
    return { error: error instanceof Error ? error.message : String(error) }
  }
})
console.log(JSON.stringify(results))
