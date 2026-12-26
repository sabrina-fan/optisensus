import assert from 'node:assert/strict'
import { assertNormalizedGenerationParameters } from './jm-010-generation-api-checks.mts'
import type { ApiResponse } from './identity-http-client.mts'
import {
  currentTask,
  invocationSubmitBodies,
  submitOperations,
  referenceBaseOf,
  type GenerationAttemptView,
  type GenerationBase,
  type GenerationReferenceView,
} from './jm-010-generation-fixtures.mts'
import { processedOf } from './jm-008-reference-http-assert.mts'
import {
  readReferences,
  referenceBodyOf,
  referencesOf,
  removeReference,
  sendReferenceUpload,
  type ReferenceCropInput,
  type ReferenceRole,
  type ReferenceTrimInput,
} from './jm-008-reference-http-flow.mts'
import { jmSend, jmTaskPath } from './jm-http-flow.mts'

export type UploadReferenceInput = {
  fileName: string
  contentType: string
  bytes: Buffer
  crop?: ReferenceCropInput
  trim?: ReferenceTrimInput
}

export type UploadedReference = {
  body: Record<string, unknown>
  reference: Record<string, unknown>
  processed: Record<string, unknown>
  sha256: string
}

export async function sendJmReferenceUpload(
  base: GenerationBase,
  role: ReferenceRole,
  input: UploadReferenceInput,
): Promise<ApiResponse> {
  const task = await currentTask(base)
  return sendReferenceUpload(referenceBaseOf(base), base.task.id, role, {
    expectedVersion: task.version,
    ...input,
  }).then((result) => result.response)
}

export async function uploadJmReference(
  base: GenerationBase,
  role: ReferenceRole,
  input: UploadReferenceInput,
): Promise<UploadedReference> {
  const task = await currentTask(base)
  const result = await sendReferenceUpload(referenceBaseOf(base), base.task.id, role, {
    expectedVersion: task.version,
    ...input,
  })
  const body = referenceBodyOf(result.response, 200)
  const reference = body.reference as Record<string, unknown>
  await currentTask(base)
  return { body, reference, processed: processedOf(reference), sha256: result.sha256 }
}

export async function removeJmReference(base: GenerationBase, role: ReferenceRole): Promise<ApiResponse> {
  const task = await currentTask(base)
  return removeReference(referenceBaseOf(base), base.task.id, role, {
    expectedVersion: task.version,
  })
}

export async function reconfirmJmReferences(base: GenerationBase): Promise<Record<string, unknown>> {
  const task = await currentTask(base)
  const response = await jmSend(
    base.ctx,
    base.group,
    'POST',
    `${jmTaskPath(base.group, base.project.id)}/${base.task.id}/references/reconfirm`,
    { expectedVersion: task.version },
  )
  const body = referenceBodyOf(response, 200)
  assert.deepEqual(body.pending_reconfirm_segment_indexes, [])
  await currentTask(base)
  return body
}

export async function sendReconfirmJmReferences(
  base: GenerationBase,
  expectedVersion: number,
): Promise<ApiResponse> {
  return jmSend(
    base.ctx,
    base.group,
    'POST',
    `${jmTaskPath(base.group, base.project.id)}/${base.task.id}/references/reconfirm`,
    { expectedVersion },
  )
}

export async function readJmReferences(base: GenerationBase): Promise<{
  task_id: string
  task_version: number
  locked: boolean
  references: Record<string, Record<string, unknown> | null>
  first_segment_wardrobe: Record<string, unknown>
  appearance_copies: Record<string, unknown>[]
}> {
  return referencesOf(await readReferences(referenceBaseOf(base), base.task.id)) as never
}

export function attemptReference(
  attempt: GenerationAttemptView,
  label: GenerationReferenceView['label'],
): GenerationReferenceView {
  const index = attempt.references.findIndex((reference) => reference.label === label)
  assert.ok(index >= 0, `生成记录缺少 ${label} 参考`)
  return attempt.references[index]!
}

export function assertProcessedReference(
  reference: GenerationReferenceView,
  processed: Record<string, unknown>,
  revision: number,
): void {
  assert.equal(reference.platformVersionId, processed.platform_version_id)
  assert.equal(reference.digest, processed.sha256)
  assert.equal(reference.mediaType, processed.content_type)
  assert.equal(reference.referenceRevision, revision)
  assert.match(String(reference.referenceId), /^jmr_/u)
  assert.equal(reference.holderId, `jm-ref:${String(reference.referenceId)}:${revision}`)
}

export function assertSecondRequestMatches(base: GenerationBase, attempt: GenerationAttemptView): void {
  const body = invocationSubmitBodies(base).at(-1)!
  assertNormalizedGenerationParameters(body.parameters as Record<string, unknown>, true)
  const generation = (
    body.input as {
      generation: {
        resolution: string
        aspectRatio: string
        references: { role: string; sample: { assetVersionId: string; digest: string; mediaType: string } }[]
      }
    }
  ).generation
  assert.equal(generation.resolution, '480p')
  assert.equal(generation.aspectRatio, '9:16')
  assert.deepEqual(
    generation.references,
    attempt.references.map((reference) => ({
      role: reference.role,
      sample: {
        assetVersionId: reference.platformVersionId,
        digest: reference.digest,
        mediaType: reference.mediaType,
      },
    })),
  )
  assert.equal(submitOperations(base), 2)
}
