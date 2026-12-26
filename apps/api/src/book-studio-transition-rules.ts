import { sha256Hex } from './book-http-support.js'
import { BookError } from './books/errors.js'
import {
  alignScript,
  STUDIO_FPS,
  type StudioApproval,
  type StudioAudio,
  type StudioDraft,
  type StudioLock,
  type TimelineLike,
} from './books/studio.js'

function staleLayoutError(): BookError {
  return new BookError('BOOK_LAYOUT_STALE', '文案或配音已变化，请重新生成排版。')
}

function approvalRequiredError(): BookError {
  return new BookError('BOOK_APPROVAL_REQUIRED', '请确认当前版本的排版。')
}

export function lockableAudio(draft: StudioDraft): StudioAudio {
  if (draft.audio === null) {
    throw new BookError('BOOK_AUDIO_REQUIRED', '还未生成配音，请先生成配音。')
  }
  if (draft.audio.duration <= 1) {
    throw new BookError('BOOK_AUDIO_TOO_SHORT', '配音时长太短。')
  }
  return draft.audio
}

export function buildLockedDraft(
  draft: StudioDraft,
  audio: StudioAudio,
  timeline: TimelineLike,
  now: Date,
): StudioDraft {
  const alignment = alignScript(draft.script, timeline, audio.duration)
  if (!alignment.ok) throw new BookError(alignment.code, alignment.message)
  const locked: StudioLock = {
    scriptHash: sha256Hex(Buffer.from(draft.script, 'utf8')),
    audioHash: audio.sha256,
    audio: audio.versionId,
    duration: audio.duration,
    frames: alignment.value.frames,
    fps: STUDIO_FPS,
    captions: alignment.value.captions,
    match: alignment.value.match,
    revision: draft.revision,
    created: now.toISOString(),
  }
  return {
    ...draft,
    locked,
    stage: 'layout',
    layouts: [],
    layoutVersion: null,
    referenceAnalysis: null,
    styleAnalysis: null,
    scenes: [],
    approved: null,
    alignmentNotice: null,
  }
}

export function currentLayoutLock(draft: StudioDraft): StudioLock {
  const locked = draft.locked
  if (locked === null) throw staleLayoutError()
  if (locked.revision !== draft.revision) throw staleLayoutError()
  if (draft.audio === null) throw staleLayoutError()
  if (locked.audioHash !== draft.audio.sha256) throw staleLayoutError()
  const scriptHash = sha256Hex(Buffer.from(draft.script, 'utf8'))
  if (locked.scriptHash !== scriptHash) throw staleLayoutError()
  return locked
}

export function assertApprovableDraft(draft: StudioDraft, revision: number): void {
  if (draft.locked === null || draft.locked.revision !== draft.revision) {
    throw staleLayoutError()
  }
  if (draft.layouts.length !== 3 || draft.layoutVersion === null) {
    throw staleLayoutError()
  }
  if (revision !== draft.revision) throw staleLayoutError()
}

export function approvalOptionOf(draft: StudioDraft, option: unknown): 0 | 1 | 2 {
  if (typeof option !== 'number' || !Number.isInteger(option) || option < 0 || option > 2) {
    throw new BookError('BOOK_APPROVAL_INVALID', '请选择排版。')
  }
  const layout = draft.layouts.find((entry) => entry.option === option)
  if (!layout) throw new BookError('BOOK_APPROVAL_INVALID', '请选择排版。')
  return option as 0 | 1 | 2
}

export function buildApprovedDraft(draft: StudioDraft, option: 0 | 1 | 2, now: Date): StudioDraft {
  return {
    ...draft,
    approved: {
      option,
      revision: draft.revision,
      layoutVersion: draft.layoutVersion!,
      created: now.toISOString(),
    },
  }
}

function approvalHeaderCurrent(approval: StudioApproval, draft: StudioDraft): boolean {
  if (approval.revision !== draft.revision) return false
  if (approval.layoutVersion !== draft.layoutVersion) return false
  return draft.layouts.some((entry) => entry.option === approval.option)
}

function lockMatchesDraft(draft: StudioDraft): boolean {
  const locked = draft.locked
  const audio = draft.audio
  if (locked === null) return false
  if (audio === null) return false
  if (locked.revision !== draft.revision) return false
  if (locked.audioHash !== audio.sha256) return false
  return locked.scriptHash === sha256Hex(Buffer.from(draft.script, 'utf8'))
}

export function finalApprovalOf(draft: StudioDraft): {
  approval: StudioApproval
  audio: StudioAudio
} {
  const approval = draft.approved
  if (approval === null) throw approvalRequiredError()
  if (!approvalHeaderCurrent(approval, draft)) throw approvalRequiredError()
  if (!lockMatchesDraft(draft)) throw approvalRequiredError()
  if (draft.scenes.length === 0) throw approvalRequiredError()
  return { approval, audio: draft.audio! }
}

export function motionCheckOf(draft: StudioDraft): number {
  const unique = new Set(draft.scenes.map((scene) => scene.motion)).size
  if (unique < Math.min(3, draft.scenes.length)) {
    throw new BookError('BOOK_RENDER_FAILED', '动效数量不足，无法出片。')
  }
  return unique
}
