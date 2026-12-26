import { galleryPatch } from './book-studio-gallery-policy.js'
import { isRecord } from './mp-005-contract.js'
import { isIdentifier } from './access-policy.js'
import { BookError } from './books/errors.js'
import { STUDIO_CATEGORIES, type StudioAudio, type StudioDraft, type StudioState } from './books/studio.js'

type DraftFields = Record<string, unknown>

function hasField(fields: DraftFields, key: string): boolean {
  return Object.hasOwn(fields, key)
}

function patchedScript(current: string, fields: DraftFields): string {
  if (!hasField(fields, 'script')) return current
  const raw = fields.script
  if (typeof raw !== 'string') throw new BookError('BOOK_SCRIPT_INVALID', '文案需为10至8000字。')
  const trimmed = raw.trim()
  const length = Array.from(trimmed).length
  if (length < 10 || length > 8000) {
    throw new BookError('BOOK_SCRIPT_INVALID', '文案需为10至8000字。')
  }
  return trimmed
}

function patchedCategory(current: StudioDraft['category'], fields: DraftFields): StudioDraft['category'] {
  if (!hasField(fields, 'category')) return current
  const raw = fields.category
  if (typeof raw !== 'string' || !STUDIO_CATEGORIES.includes(raw as StudioDraft['category'])) {
    throw new BookError('BOOK_CATEGORY_INVALID', '稿件分类不合法。')
  }
  return raw as StudioDraft['category']
}

function patchedTitle(current: string, fields: DraftFields): string {
  if (!hasField(fields, 'title')) return current
  if (typeof fields.title !== 'string') {
    throw new BookError('INVALID_BOOK_INPUT', '请求参数不合法')
  }
  if (!fields.title.trim()) {
    throw new BookError('INVALID_BOOK_INPUT', '请求参数不合法')
  }
  return fields.title
}

function patchedStyleIds(current: string[], fields: DraftFields): string[] {
  if (!hasField(fields, 'styleIds')) return current
  const raw = fields.styleIds
  if (
    !Array.isArray(raw) ||
    raw.length > 6 ||
    !raw.every((entry) => typeof entry === 'string' && entry.length > 0 && entry.length <= 64)
  ) {
    throw new BookError('BOOK_STYLE_INVALID', '样式选择不合法。')
  }
  return [...new Set(raw as string[])]
}

function patchedAudio(current: StudioAudio | null, fields: DraftFields): StudioAudio | null {
  if (!hasField(fields, 'audio')) return current
  if (fields.audio === null) return null
  if (
    typeof fields.audio === 'string' &&
    current !== null &&
    (fields.audio === current.versionId || fields.audio === current.id)
  ) {
    return current
  }
  throw new BookError('INVALID_BOOK_INPUT', '请求参数不合法')
}

function hadAlignment(draft: StudioDraft): boolean {
  if (draft.locked !== null) return true
  if (draft.layouts.length > 0) return true
  if (draft.approved !== null) return true
  return draft.layoutVersion !== null
}

function alignmentNoticeFor(draft: StudioDraft, script: string, audio: StudioAudio | null): string | null {
  const audioPreserved = audio !== null && draft.audio !== null && audio.versionId === draft.audio.versionId
  const affected = script !== draft.script || hadAlignment(draft)
  if (!audioPreserved || !affected) return null
  return '文案已更新，原音频已保留，原对齐结果已失效，请重新绑定配音。'
}

function referenceOf(draft: StudioDraft, fields: DraftFields): StudioDraft['referenceVideo'] {
  if (!hasField(fields, 'referenceVideo')) return draft.referenceVideo
  const raw = fields.referenceVideo
  if (raw === null) return null
  if (
    isRecord(raw) &&
    Object.keys(raw).length === 3 &&
    isIdentifier(raw.projectId) &&
    isIdentifier(raw.versionId) &&
    isIdentifier(raw.assetId) &&
    (!draft.referenceProjectId || draft.referenceProjectId === raw.projectId)
  ) {
    return { projectId: raw.projectId, versionId: raw.versionId, assetId: raw.assetId }
  }
  throw new BookError('INVALID_BOOK_INPUT', '请选择当前项目已登记的视频版本。')
}

export function applyDraftPatch(draft: StudioDraft, fields: DraftFields): StudioDraft {
  const script = patchedScript(draft.script, fields)
  const category = patchedCategory(draft.category, fields)
  const title = patchedTitle(draft.title, fields)
  const styleIds = patchedStyleIds(draft.styleIds, fields)
  const audio = patchedAudio(draft.audio, fields)
  const visualOnly = visualPatch(fields, draft, { script, title, category, audio })
  const revision = draft.revision + 1
  const locked =
    visualOnly && draft.locked?.revision === draft.revision ? { ...draft.locked, revision } : null
  return {
    ...draft,
    title,
    category,
    script,
    styleIds,
    audio,
    revision,
    stage: locked ? 'layout' : 'script',
    locked,
    layoutVersion: null,
    layoutAttempts: {},
    layoutInputs: null,
    referenceAnalysis: null,
    styleAnalysis: null,
    scenes: [],
    layouts: [],
    approved: null,
    alignmentNotice: visualOnly ? draft.alignmentNotice : alignmentNoticeFor(draft, script, audio),
    ...visualSelection(draft, fields),
  }
}
function visualSelection(draft: StudioDraft, fields: DraftFields) {
  const referenceVideo = referenceOf(draft, fields)
  const gallery = hasField(fields, 'gallery')
    ? galleryPatch(fields.gallery, referenceVideo?.projectId ?? draft.referenceProjectId)
    : draft.gallery
  const projectId = referenceVideo?.projectId ?? gallery?.projectId
  return {
    referenceVideo,
    ...(projectId ? { referenceProjectId: projectId } : {}),
    ...(gallery !== undefined ? { gallery } : {}),
  }
}

export function applyAudioUpdate(draft: StudioDraft, audio: StudioAudio): StudioDraft {
  return {
    ...draft,
    audio,
    revision: draft.revision + 1,
    stage: 'script',
    locked: null,
    layoutVersion: null,
    layoutAttempts: {},
    layoutInputs: null,
    referenceAnalysis: null,
    styleAnalysis: null,
    scenes: [],
    layouts: [],
    approved: null,
    alignmentNotice: '配音已更新，请重新对齐字幕并确认排版。',
  }
}

export function replaceDraftState(state: StudioState, index: number, draft: StudioDraft): StudioState {
  const drafts = state.drafts.map((entry, position) => (position === index ? draft : entry))
  return { ...state, drafts }
}

function visualPatch(
  fields: DraftFields,
  draft: StudioDraft,
  patch: Pick<StudioDraft, 'title' | 'category' | 'script' | 'audio'>,
) {
  return (
    (hasField(fields, 'referenceVideo') || hasField(fields, 'styleIds') || hasField(fields, 'gallery')) &&
    patch.script === draft.script &&
    patch.audio === draft.audio &&
    patch.category === draft.category &&
    patch.title === draft.title
  )
}
