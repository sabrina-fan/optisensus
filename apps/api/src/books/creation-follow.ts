import { BookError } from './errors.ts'
import { MOTIONS } from './studio-constants.ts'
import type { StudioDraft, StudioLock, StudioScene } from './studio-types.ts'
import type {
  CreationFilmSummary,
  CreationRhythmCut,
  CreationSourceLookup,
  CreationSourceSnapshot,
} from './creation-types.ts'

const LAYOUT_NAMES = ['纸感编辑排版', '深色知识排版', '清爽图解排版'] as const
const SOURCE_UNAVAILABLE_MESSAGE = '这条历史成片缺少可用分镜或已移除，无法延续，请重新选择本书成片。'
const SOURCE_INVALID_MESSAGE = '请选择本书的历史成片。'

function round(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

export function rhythmFromScenes(
  scenes: readonly StudioScene[],
  frames: number,
  fps: number,
): CreationRhythmCut[] {
  if (!Number.isFinite(frames) || frames <= 0 || !Number.isFinite(fps) || fps <= 0) return []
  return scenes.map((scene) => ({
    fraction: round(scene.from / frames, 6),
    durationSeconds: round((scene.to - scene.from) / fps, 3),
    kind: scene.motion,
  }))
}

type RhythmValues = { fraction: number; duration: number; kind: string }

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function rhythmValuesOf(item: unknown): RhythmValues | null {
  if (typeof item !== 'object' || item === null) return null
  const cut = item as Record<string, unknown>
  if (!isFiniteNumber(cut.fraction)) return null
  if (!isFiniteNumber(cut.durationSeconds) || cut.durationSeconds <= 0) return null
  if (typeof cut.kind !== 'string' || cut.kind.length === 0) return null
  return { fraction: cut.fraction, duration: cut.durationSeconds, kind: cut.kind }
}

function validRhythmPosition(values: RhythmValues, index: number, previous: number): boolean {
  if (index === 0 && Math.abs(values.fraction) > 1e-9) return false
  if (values.fraction <= previous) return false
  if (index > 0 && values.fraction >= 1) return false
  return values.duration > 0
}

function validRhythm(raw: unknown): raw is CreationRhythmCut[] {
  if (!Array.isArray(raw) || raw.length < 1) return false
  let previous = -1
  for (const [index, item] of raw.entries()) {
    const values = rhythmValuesOf(item)
    if (values === null || !validRhythmPosition(values, index, previous)) return false
    previous = values.fraction
  }
  return true
}

function summaryOf(
  raw: unknown,
  draft: StudioDraft,
  style: {
    styleId: string
    styleName: string
    layout: 0 | 1 | 2
    layoutName: string
    rhythm: CreationRhythmCut[]
    sha256: string
  },
): CreationFilmSummary | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const record = raw as Record<string, unknown>
  return {
    title: typeof record.title === 'string' && record.title.length > 0 ? record.title : draft.title,
    styleId: style.styleId,
    styleName: style.styleName,
    layout: style.layout,
    layoutName: style.layoutName,
    scenes: style.rhythm.length,
    frames: typeof record.frames === 'number' ? record.frames : 0,
    duration: typeof record.duration === 'number' ? record.duration : 0,
    fps: typeof record.fps === 'number' ? record.fps : 0,
    sha256: typeof record.sha256 === 'string' ? record.sha256 : style.sha256,
  }
}

type ExportCreation = NonNullable<StudioDraft['exports'][number]['creation']>

function unavailableSource(): CreationSourceLookup {
  return { ok: false, code: 'BOOK_CREATION_SOURCE_UNAVAILABLE', message: SOURCE_UNAVAILABLE_MESSAGE }
}

function validExportCreation(creation: ExportCreation): boolean {
  const layout = creation.layout
  if (layout !== 0 && layout !== 1 && layout !== 2) return false
  if (typeof creation.styleId !== 'string' || creation.styleId.length === 0) return false
  if (typeof creation.styleName !== 'string' || creation.styleName.length === 0) return false
  return validRhythm(creation.rhythm)
}

function sourceFromExport(
  draft: StudioDraft,
  exportId: string,
  exported: StudioDraft['exports'][number],
): CreationSourceLookup {
  const creation = exported.creation
  if (creation === undefined || !validExportCreation(creation)) return unavailableSource()
  const layout = creation.layout
  const summary = summaryOf(creation.summary, draft, {
    styleId: creation.styleId,
    styleName: creation.styleName,
    layout,
    layoutName: creation.layoutName || LAYOUT_NAMES[layout],
    rhythm: creation.rhythm,
    sha256: exported.sha256,
  })
  if (summary === undefined) return unavailableSource()
  return {
    ok: true,
    source: {
      exportId,
      draftId: draft.id,
      title: summary.title,
      styleId: creation.styleId,
      styleName: creation.styleName,
      layout,
      layoutName: creation.layoutName || LAYOUT_NAMES[layout],
      rhythm: creation.rhythm.map((cut) => ({ ...cut })),
      summary,
    },
  }
}

export function creationSourceOf(drafts: readonly StudioDraft[], exportId: string): CreationSourceLookup {
  for (const draft of drafts) {
    const exported = draft.exports.find((entry) => entry.id === exportId)
    if (exported !== undefined) return sourceFromExport(draft, exportId, exported)
  }
  return { ok: false, code: 'BOOK_CREATION_SOURCE_INVALID', message: SOURCE_INVALID_MESSAGE }
}

function sceneTokens(text: string): string[] {
  const raw = text
    .split(/[，。！？、：；,!?;:\s]+/u)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2 && part.length <= 22)
  if (raw.length > 0) return raw.slice(0, 4)
  const compact = text.replace(/\s+/gu, '')
  const chunks: string[] = []
  for (let index = 0; index < compact.length && chunks.length < 4; index += 12) {
    chunks.push(compact.slice(index, index + 12))
  }
  return chunks
}

function cutBoundaries(rhythm: readonly CreationRhythmCut[], locked: StudioLock): number[] {
  const count = rhythm.length
  const minFrames = Math.max(1, Math.round(1.03 * locked.fps))
  if (locked.frames < count * minFrames) {
    throw new BookError(
      'BOOK_CREATION_SOURCE_UNAVAILABLE',
      '历史片切镜节奏与新配音时长不兼容，无法可靠延续。',
    )
  }
  const tolerance = Math.round(0.54 * locked.fps)
  const boundaries = [0]
  const starts = [...new Set(locked.captions.map((caption) => caption.from))]
  for (let index = 1; index < count; index += 1) {
    const previous = boundaries[index - 1]!
    const target = Math.round(rhythm[index]!.fraction * locked.frames)
    const lower = previous + minFrames
    const upper = locked.frames - minFrames * (count - index)
    const candidates = starts
      .filter((start) => start >= lower && start <= upper && Math.abs(start - target) <= tolerance)
      .sort((left, right) => Math.abs(left - target) - Math.abs(right - target) || left - right)
    const cut = candidates[0] ?? Math.min(upper, Math.max(lower, target))
    boundaries.push(cut)
  }
  boundaries.push(locked.frames)
  return boundaries
}

export function remapFollowScenes(
  source: Pick<CreationSourceSnapshot, 'rhythm'>,
  locked: StudioLock,
  pageRefs: readonly number[],
): StudioScene[] {
  if (!validRhythm(source.rhythm) || locked.frames <= 0 || locked.fps <= 0) {
    throw new BookError('BOOK_CREATION_SOURCE_UNAVAILABLE', SOURCE_UNAVAILABLE_MESSAGE)
  }
  const boundaries = cutBoundaries(source.rhythm, locked)
  return source.rhythm.map((cut, index) => {
    const from = boundaries[index]!
    const to = boundaries[index + 1]!
    const captions = locked.captions.filter((caption) => caption.from < to && caption.to > from)
    const text = captions.map((caption) => caption.text).join('')
    const tokens = sceneTokens(text)
    const first = tokens[0]
    const title = Array.from(first && first.length >= 2 ? first : text)
      .slice(0, 22)
      .join('')
    const motion = MOTIONS.includes(cut.kind) ? cut.kind : 'keyword-stack'
    const page = pageRefs.length > 0 ? pageRefs[Math.min(index, pageRefs.length - 1)]! : 1
    return {
      id: `scene-${index + 1}`,
      from,
      to,
      title,
      text,
      tokens,
      motion,
      reason: `沿用历史片切镜节奏：${cut.kind}`,
      page,
      media: null,
    }
  })
}
