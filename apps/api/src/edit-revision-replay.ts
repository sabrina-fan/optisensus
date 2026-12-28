import { isDeepStrictEqual } from 'node:util'
import type { GeneratePatchBody } from './edit-revision/input.js'
import type { EditPatchRecord } from './edit-revision/types.js'
import { EditRevisionError } from './edit-revision/errors.js'

function requestedReplacement(patch: EditPatchRecord): GeneratePatchBody['replacementAsset'] {
  if (patch.modelInvocation.replacementAsset !== undefined) return patch.modelInvocation.replacementAsset
  const op = patch.operations.find((item) => item.op === 'replace_asset')
  return op ? { assetId: op.assetId, versionId: op.versionId } : null
}

export function replayOrConflict(
  existing: EditPatchRecord,
  request: GeneratePatchBody,
): { replayed: true; patch: EditPatchRecord } {
  const original: GeneratePatchBody = {
    ...(existing.modelInvocation.includeCurrentFrames ? { includeCurrentFrames: true } : {}),
    ...(existing.modelInvocation.layoutPreview
      ? { layoutPreview: existing.modelInvocation.layoutPreview }
      : {}),
    ...(existing.modelInvocation.visionMode ? { visionMode: existing.modelInvocation.visionMode } : {}),
    prompt: existing.prompt,
    templateId: existing.templateId,
    templateVersion: existing.templateVersion,
    profileKey: existing.modelProfileKey,
    parameters: existing.modelInvocation.parameters,
    annotationIds: existing.annotationIds,
    expectedRevision: existing.baseRevision,
    expectedFlowVersion: existing.baseFlowVersion,
    idempotencyKey: existing.idempotencyKey,
    replacementAsset: requestedReplacement(existing),
  }
  if (!isDeepStrictEqual(original, request)) {
    throw new EditRevisionError('EDIT_REVISION_PATCH_CONFLICT', '幂等键对应不同的补丁生成请求')
  }
  return { replayed: true, patch: existing }
}
