import { parseReferenceCropDraft, parseReferenceTrimDraft } from '../../../../../../lib/jm-reference-form.ts'
import type {
  ReferenceCrop,
  ReferenceCropDraft,
  ReferenceRole,
  ReferenceTrim,
  ReferenceTrimDraft,
} from '../../../../../../lib/jm-reference-types.ts'
import type { TrimRole } from './reference-panel-format.ts'
import type { ReferencePanelDraftState } from './use-reference-panel-drafts.ts'
import type { ReferenceEditorState } from './use-reference-state.ts'

export type ReferencePanelActions = {
  uploadOf: (role: ReferenceRole) => void
  attachOf: (role: ReferenceRole) => void
  extractOfWardrobe: () => void
}

type ErrorReporter = Pick<ReferenceEditorState, 'reportError'>

function parseRoleCrop(
  role: ReferenceRole,
  cropDraft: ReferenceCropDraft,
  reporter: ErrorReporter,
): ReferenceCrop | null | 'invalid' {
  const parsed = parseReferenceCropDraft(cropDraft)
  if (!parsed.ok) {
    reporter.reportError(role, parsed.message)
    return 'invalid'
  }
  return parsed.value
}

function parseRoleTrim(
  role: TrimRole,
  trimDraft: ReferenceTrimDraft,
  reporter: ErrorReporter,
): ReferenceTrim | null | 'invalid' {
  const parsed = parseReferenceTrimDraft(trimDraft)
  if (!parsed.ok) {
    reporter.reportError(role, parsed.message)
    return 'invalid'
  }
  return parsed.value
}

function parseCropAndTrim(
  role: ReferenceRole,
  drafts: ReferencePanelDraftState,
  reporter: ErrorReporter,
): { crop: ReferenceCrop | null; trim: ReferenceTrim | null } | null {
  const crop = parseRoleCrop(role, drafts.crops[role], reporter)
  if (crop === 'invalid') return null
  if (role === 'wardrobe' || role === 'scene_image') return { crop, trim: null }
  const trim = parseRoleTrim(role, drafts.trims[role], reporter)
  if (trim === 'invalid') return null
  return { crop, trim }
}

function uploadRoleReference(input: {
  role: ReferenceRole
  drafts: ReferencePanelDraftState
  reference: Pick<ReferenceEditorState, 'upload' | 'reportError'>
}) {
  const { role, drafts, reference } = input
  const file = drafts.files[role]
  if (!file) return
  const parsed = parseCropAndTrim(role, drafts, reference)
  if (!parsed) return
  reference.upload(role, file, parsed.crop, parsed.trim)
}

function attachRoleReference(input: {
  role: ReferenceRole
  drafts: ReferencePanelDraftState
  reference: Pick<ReferenceEditorState, 'attach' | 'reportError'>
}) {
  const { role, drafts, reference } = input
  const platformVersionId = drafts.attachVersions[role].trim()
  if (platformVersionId.length === 0) return
  const parsed = parseCropAndTrim(role, drafts, reference)
  if (!parsed) return
  reference.attach(role, platformVersionId, parsed.crop, parsed.trim)
}

function extractWardrobeReference(input: {
  drafts: ReferencePanelDraftState
  reference: Pick<ReferenceEditorState, 'extractWardrobe' | 'reportWardrobeError'>
}) {
  const parsed = parseReferenceCropDraft(input.drafts.wardrobeCrop)
  if (!parsed.ok) {
    input.reference.reportWardrobeError(parsed.message)
    return
  }
  input.reference.extractWardrobe(parsed.value)
}

export function createReferencePanelActions(
  drafts: ReferencePanelDraftState,
  reference: ReferenceEditorState,
): ReferencePanelActions {
  return {
    uploadOf: (role) => uploadRoleReference({ role, drafts, reference }),
    attachOf: (role) => attachRoleReference({ role, drafts, reference }),
    extractOfWardrobe: () => extractWardrobeReference({ drafts, reference }),
  }
}
