import {
  addExistingAttachment,
  createInitialAttachments,
  newFrameIntentKey,
  type FrameAttachment,
  type FrameVersionKey,
} from './frame-jobs-model.ts'

export type FrameDraft = {
  readonly versionKey: FrameVersionKey
  readonly attachments: FrameAttachment[]
  readonly operationId: string
  readonly authorizationValid: boolean
  readonly authorizationExpiresAt: string
}

export type FrameDraftAction =
  | { type: 'set_version'; versionKey: FrameVersionKey }
  | { type: 'remove_attachment'; attachmentId: string }
  | { type: 'add_existing_attachment' }
  | { type: 'set_authorization_valid'; valid: boolean }
  | { type: 'attach_current'; attachment: FrameAttachment }
  | { type: 'bump_operation' }

function futureExpiry(): string {
  return new Date(Date.now() + 30 * 60 * 1000).toISOString()
}

export function createFrameDraft(versionKey: FrameVersionKey = 'v1'): FrameDraft {
  return {
    versionKey,
    attachments: createInitialAttachments(),
    operationId: newFrameIntentKey(),
    authorizationValid: true,
    authorizationExpiresAt: futureExpiry(),
  }
}

function nextDraft(state: FrameDraft, next: Omit<FrameDraft, 'operationId'>): FrameDraft {
  return { ...next, operationId: newFrameIntentKey() }
}

function withAttachments(state: FrameDraft, attachments: FrameAttachment[]): FrameDraft {
  if (attachments.length === state.attachments.length) return state
  return nextDraft(state, { ...state, attachments })
}

function reduceVersion(state: FrameDraft, versionKey: FrameVersionKey): FrameDraft {
  if (versionKey === state.versionKey) return state
  return nextDraft(state, { ...state, versionKey })
}

function reduceRemove(state: FrameDraft, attachmentId: string): FrameDraft {
  return withAttachments(
    state,
    state.attachments.filter((entry) => entry.id !== attachmentId),
  )
}

function reduceAuthorization(state: FrameDraft, valid: boolean): FrameDraft {
  if (valid === state.authorizationValid) return state
  return nextDraft(state, {
    ...state,
    authorizationValid: valid,
    authorizationExpiresAt: valid ? futureExpiry() : state.authorizationExpiresAt,
  })
}

function reduceAttachCurrent(state: FrameDraft, attachment: FrameAttachment): FrameDraft {
  if (state.attachments.some((entry) => entry.id === attachment.id)) return state
  return nextDraft(state, { ...state, attachments: [...state.attachments, attachment] })
}

export function frameDraftReducer(state: FrameDraft, action: FrameDraftAction): FrameDraft {
  switch (action.type) {
    case 'set_version':
      return reduceVersion(state, action.versionKey)
    case 'remove_attachment':
      return reduceRemove(state, action.attachmentId)
    case 'add_existing_attachment':
      return withAttachments(state, addExistingAttachment(state.attachments))
    case 'set_authorization_valid':
      return reduceAuthorization(state, action.valid)
    case 'attach_current':
      return reduceAttachCurrent(state, action.attachment)
    default:
      return nextDraft(state, { ...state })
  }
}
