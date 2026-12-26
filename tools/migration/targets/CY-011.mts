import { assertRecord, jsonObject, runAdapter } from '../adapter.mts'
import assert from 'node:assert/strict'
import { syntheticSpeechWav } from '../../../apps/api/test/support/book-studio-fixture.mts'
import { readProjectZip } from '../../../apps/api/src/editor-delivery/zip.ts'
import { BookError } from '../../../apps/api/src/books/errors.ts'
import { buildScenes, PALETTES, type StudioDraft } from '../../../apps/api/src/books/studio.ts'
const { localIdeasOrThrow, selectDraftFromIdea } =
  await import('../../../apps/api/src/book-studio-ideas-support.ts')
const { buildStudioAudio } = await import('../../../apps/api/src/book-studio-audio-support.ts')
const { applyAudioUpdate, applyDraftPatch } = await import('../../../apps/api/src/book-studio-draft-rules.ts')
const rules = await import('../../../apps/api/src/book-studio-transition-rules.ts')
const { layoutUpdatedDraft } = await import('../../../apps/api/src/book-studio-layout-support.ts')
const { exportBundle, filmRenderRequest } =
  await import('../../../apps/api/src/book-studio-finalize-support.ts')

type Input = {
  script: string
  pageRefs: number[]
  duration: number
  words: { text: string; beginMs: number; endMs: number }[]
  option: number | null
  edit?: string
}
const now = new Date('2026-01-01T00:00:00Z')
function prepare(input: Input, bytes: Buffer) {
  const idea = selectDraftFromIdea({
    id: 'idea',
    date: '2026-01-01',
    created: now.toISOString(),
    generator: 'local',
    salesVerified: false,
    title: '游园',
    category: 'pages',
    script: input.script,
    pageRefs: input.pageRefs,
    referenceIds: [],
    adaptation: '',
    tags: [],
  })
  const draft = applyAudioUpdate(
    idea,
    buildStudioAudio({
      id: 'voice',
      versionId: 'voice-v1',
      bytes,
      contentType: 'audio/wav',
      fileName: 'park.wav',
      duration: input.duration,
      created: now.toISOString(),
    }),
  )
  const locked = rules.buildLockedDraft(
    draft,
    rules.lockableAudio(draft),
    { sentences: [{ words: input.words }] },
    now,
  )
  const scenes = buildScenes(rules.currentLayoutLock(locked), locked.pageRefs)
  assert(scenes.ok)
  // 三张预览的存储元数据为合成输入，不运行预览渲染器。
  const layouts = PALETTES.map(({ option, label, ...palette }) => ({
    option,
    label,
    palette,
    file: option + '.png',
    frame: 0,
    project: 'park',
    previewVersionId: 'preview-' + option,
    previewSha256: '0'.repeat(64),
    previewByteSize: 100,
  }))
  const review = layoutUpdatedDraft(locked, { scenes: scenes.value, layouts, layoutVersion: 'v1' })
  if (input.option === null) return review
  rules.assertApprovableDraft(review, review.revision)
  return rules.buildApprovedDraft(review, rules.approvalOptionOf(review, input.option), now)
}

function readTimeline(data: Buffer) {
  const { scenes, approved } = jsonObject(data.toString())
  assertRecord(approved)
  assert(typeof approved.option === 'number' && Array.isArray(scenes))
  const shots = scenes.map((scene: unknown) => {
    assertRecord(scene)
    const { page, from, to } = scene
    assert(typeof page === 'number' && typeof from === 'number' && typeof to === 'number')
    return [page, from, to]
  })
  return { shots, option: approved.option }
}

function deliver(draft: StudioDraft, bytes: Buffer) {
  const { approval } = rules.finalApprovalOf(draft)
  const palette = PALETTES.find((p) => p.option === approval.option)
  assert(palette)
  const film = filmRenderRequest(draft, palette, bytes)
  const { srtBytes, zipBytes } = exportBundle(draft, 'park', palette, bytes)
  const entries = readProjectZip(zipBytes)
  function entry(name: string) {
    const data = entries.get(name)
    assert(data)
    return data
  }
  return {
    ...readTimeline(entry('data.json')),
    video: [film.width, film.height, film.fps, film.frames],
    audioIntact: film.audio.equals(bytes) && entry('audio.wav').equals(bytes),
    subtitlesIntact: entry('subtitles.srt').equals(srtBytes),
    srt: srtBytes.toString(),
  }
}
await runAdapter((input: Input | { pages: string[] }) => {
  let edited: StudioDraft | undefined
  try {
    if ('pages' in input) {
      const pages = input.pages.map((text, index) => ({
        page: index + 1,
        text,
        rotation: 0,
        orientation: 'portrait' as const,
        width: 600,
        height: 800,
      }))
      return localIdeasOrThrow('游园', pages, now).map(({ pageRefs, referenceIds }) => ({
        pageRefs,
        referenceIds,
      }))
    }
    const bytes = syntheticSpeechWav(input.duration)
    const draft = prepare(input, bytes)
    if (input.edit !== undefined) edited = applyDraftPatch(draft, { script: input.edit })
    return deliver(edited ?? draft, bytes)
  } catch (error) {
    if (
      !(error instanceof BookError) ||
      ![
        'BOOK_NO_IDEAS',
        'BOOK_ALIGNMENT_ANCHORS',
        'BOOK_AUDIO_TOO_SHORT',
        'BOOK_ALIGNMENT_FAILED',
        'BOOK_APPROVAL_REQUIRED',
      ].includes(error.code)
    )
      throw error
    return {
      error: error.code,
      ...(edited
        ? {
            locked: edited.locked !== null,
            approved: edited.approved !== null,
            notice: Boolean(edited.alignmentNotice),
          }
        : {}),
    }
  }
})
