import type { ProjectReference } from './video-workspace-types.ts'
import { initialVideoDraft, nextVideoReferenceDraft } from '../../../../../../lib/video-generation-model.ts'
import type {
  VideoFormDraft,
  VideoModelPolicy,
  VideoReferenceRole,
} from '../../../../../../lib/video-generation-types.ts'

function mapReferences(
  current: VideoFormDraft | null,
  update: (reference: VideoFormDraft['references'][number]) => VideoFormDraft['references'][number],
): VideoFormDraft | null {
  if (current === null) return current
  return { ...current, references: current.references.map(update) }
}

export function selectModelDraft(
  policies: readonly VideoModelPolicy[],
  profileKey: string,
): VideoFormDraft | undefined {
  const policy = policies.find((entry) => entry.profile.profileKey === profileKey)
  return policy ? initialVideoDraft(policy) : undefined
}

export function draftWithParameter(
  current: VideoFormDraft | null,
  name: string,
  value: string | boolean,
): VideoFormDraft | null {
  if (current === null) return current
  return { ...current, parameterValues: { ...current.parameterValues, [name]: value } }
}

export function draftWithAspectRatio(current: VideoFormDraft | null, value: string): VideoFormDraft | null {
  if (current === null) return current
  return {
    ...current,
    aspectRatio: value,
    parameterValues: { ...current.parameterValues, aspectRatio: value },
  }
}

export function draftWithCount(current: VideoFormDraft | null, value: number): VideoFormDraft | null {
  return current === null ? current : { ...current, count: value }
}

export function draftWithAddedReference(
  current: VideoFormDraft | null,
  policy: VideoModelPolicy | undefined,
  choice?: ProjectReference,
): VideoFormDraft | null {
  if (current === null || policy === undefined) return current
  if (policy.roles.length === 0 || current.references.length >= policy.maxReferences) return current
  if (choice && !policy.roles.includes(choice.role)) return current
  const id = `ref-${globalThis.crypto.randomUUID()}`
  return {
    ...current,
    references: [
      ...current.references,
      choice ? { ...choice, id } : nextVideoReferenceDraft(policy, current.references, id),
    ],
  }
}

export function draftWithReferenceRole(
  current: VideoFormDraft | null,
  id: string,
  role: VideoReferenceRole,
): VideoFormDraft | null {
  return mapReferences(current, (reference) => (reference.id === id ? { ...reference, role } : reference))
}

export function draftWithReferenceAsset(
  current: VideoFormDraft | null,
  id: string,
  assetId: string,
): VideoFormDraft | null {
  return mapReferences(current, (reference) => (reference.id === id ? { ...reference, assetId } : reference))
}

export function draftWithoutReference(current: VideoFormDraft | null, id: string): VideoFormDraft | null {
  if (current === null) return current
  return {
    ...current,
    references: current.references.filter((reference) => reference.id !== id),
  }
}
