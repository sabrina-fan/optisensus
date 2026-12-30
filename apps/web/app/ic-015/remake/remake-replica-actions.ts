import type { SpeechSelection } from './remake-replica-speech.ts'
import {
  cancelRemakeAnalysis,
  cancelRemakeRun,
  createRemakePlan,
  patchRemakePlan,
  reconcileRemakeAnalysis,
  recoverRemakeRun,
  reviewRemakeShot,
  runRemakePreviewOrExport,
} from '../../../lib/remake-plan-client.ts'
import type { RemakePlanDetail, RemakePlanShot } from '../../../lib/remake-plan-types.ts'
import type { RemakeReference } from '../../../lib/remake-types.ts'
import { uploadAssetMedia } from '../../../lib/remake-upload.ts'

export type ReplicaCreateForm = {
  name: string
  cutsText: string
  speech: SpeechSelection | null
  ocrProfileKey: string
}

type ReplicaCreatePayload = {
  referenceId: string
  name: string
  cuts?: number[]
  speechProfileKey?: string
  ocrProfileKey?: string
}

export function replicaCreatePayload(
  reference: RemakeReference,
  input: ReplicaCreateForm,
): ReplicaCreatePayload {
  const cuts = input.cutsText
    .split(',')
    .map((part) => part.trim())
    .filter((part) => /^\d+$/u.test(part))
    .map(Number)
  return {
    referenceId: reference.id,
    name: input.name.trim() || `${reference.fileName} 复刻`,
    ...(cuts.length > 0 ? { cuts } : {}),
    ...(input.speech ? { speechProfileKey: input.speech.profile.profileKey } : {}),
    ...(input.ocrProfileKey.trim().length > 0 ? { ocrProfileKey: input.ocrProfileKey.trim() } : {}),
  }
}

export function submitCreatePlan(
  workspaceId: string,
  projectId: string,
  reference: RemakeReference,
  input: ReplicaCreateForm,
  requestKey: string,
) {
  return createRemakePlan(workspaceId, projectId, {
    requestKey,
    ...replicaCreatePayload(reference, input),
  })
}

export function submitSaveShot(
  workspaceId: string,
  projectId: string,
  detail: RemakePlanDetail,
  shot: RemakePlanShot,
) {
  return patchRemakePlan(workspaceId, projectId, detail.plan.planId, {
    expectedVersion: detail.plan.latestVersion,
    shots: [
      {
        index: shot.index,
        replacement: shot.replacement,
        camera: shot.camera,
        amount: shot.amount,
        transition: shot.transition,
        transitionFrames: shot.transitionFrames,
        direction: shot.direction,
        heading: shot.heading,
        body: shot.body,
        hideText: shot.hideText,
      },
    ],
  })
}

export async function submitReplaceShotFile(
  workspaceId: string,
  projectId: string,
  detail: RemakePlanDetail,
  index: number,
  file: File,
) {
  const category = file.type.startsWith('video/') ? 'video' : 'image'
  const uploaded = await uploadAssetMedia(workspaceId, projectId, file, category)
  if (!uploaded.ok) return uploaded
  return patchRemakePlan(workspaceId, projectId, detail.plan.planId, {
    expectedVersion: detail.plan.latestVersion,
    shots: [
      {
        index,
        replacement: {
          assetId: uploaded.value.assetId,
          versionId: uploaded.value.versionId,
          objectVersion: uploaded.value.versionId,
          sha256: uploaded.value.sha256,
          contentType: uploaded.value.contentType,
          fileName: uploaded.value.fileName,
          kind: uploaded.value.kind,
        },
      },
    ],
  })
}

export function submitReviewShot(input: {
  workspaceId: string
  projectId: string
  detail: RemakePlanDetail
  index: number
  nextStatus: 'pending' | 'approved' | 'flagged'
  note: string
}) {
  return reviewRemakeShot(input.workspaceId, input.projectId, input.detail.plan.planId, input.index, {
    expectedVersion: input.detail.plan.latestVersion,
    status: input.nextStatus,
    note: input.note.trim().length > 0 ? input.note.trim() : null,
  })
}

export function submitAnalysisAction(
  workspaceId: string,
  projectId: string,
  planId: string,
  action: 'reconcile' | 'cancel',
) {
  return action === 'reconcile'
    ? reconcileRemakeAnalysis(workspaceId, projectId, planId)
    : cancelRemakeAnalysis(workspaceId, projectId, planId)
}

export function submitTriggerRun(input: {
  workspaceId: string
  projectId: string
  detail: RemakePlanDetail
  kind: 'preview' | 'export'
  engine: 'self' | 'internal-popost'
  requestKey: string
}) {
  return runRemakePreviewOrExport(input.workspaceId, input.projectId, input.detail.plan.planId, input.kind, {
    requestKey: input.requestKey,
    engine: input.engine,
    version: input.detail.plan.latestVersion,
  })
}

export function submitRunAction(
  workspaceId: string,
  projectId: string,
  planId: string,
  runId: string,
  action: 'cancel' | 'recover',
) {
  return action === 'cancel'
    ? cancelRemakeRun(workspaceId, projectId, planId, runId)
    : recoverRemakeRun(workspaceId, projectId, planId, runId)
}
