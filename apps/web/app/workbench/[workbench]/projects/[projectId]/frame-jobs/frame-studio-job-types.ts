'use client'

import type { AttachmentFailure } from '../../../../../../lib/frame-studio-attachments.ts'
import type { StudioAttachmentActions } from './frame-studio-attachment-actions.ts'
import type {
  StudioJobState,
  StudioNoticeState,
  StudioPlayerState,
  StudioSourceState,
} from './frame-studio-workspace-state.ts'

export type JobActionDeps = {
  readonly base: string
  readonly projectRevision: number
  readonly source: StudioSourceState
  readonly player: StudioPlayerState
  readonly attachments: StudioAttachmentActions
  readonly jobs: StudioJobState
  readonly notice: StudioNoticeState
  readonly attachmentValidation: AttachmentFailure | undefined
  readonly submitDisabledReason: string
}
