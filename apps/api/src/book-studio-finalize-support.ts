import { decodeEffects } from './book-creation-effect-audio.ts'
import type { PageSlot } from './book-studio-pages.js'
import type { CreationVoice } from './book-creation-voice.js'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { mixSound } from './sound/mix.js'
import { encodeWavPcm16 } from './sound/wav.js'
import type { SoundSnapshot } from './sound/types.js'
import {
  openMediaWorkspace,
  closeMediaWorkspace,
  decodePcm,
  pcmCap,
  SAMPLE_RATE,
  CHANNELS,
} from './sound-media-tools.js'
import { sha256Hex } from './book-http-support.js'
import { BookError } from './books/errors.js'
import {
  buildSrt,
  STUDIO_FPS,
  STUDIO_HEIGHT,
  STUDIO_WIDTH,
  zipProject,
  type StudioDraft,
  type StudioExport,
  type StudioPalette,
} from './books/studio.js'
import { zipAudioName } from './book-studio-audio-support.js'
import type { StudioCreationExport } from './books/creation-types.js'
import type { BookStudioCaller, BookStudioPlatformService } from './book-studio-platform.service.js'
import type { FilmRenderInput, FilmRenderOutput } from './book-studio-renderer.js'

export function layoutVariant(draft: StudioDraft, palette: StudioPalette) {
  if (draft.referenceAnalysis) return { variant: 0 as const }
  if (draft.styleAnalysis) return { variant: palette.option }
  return {}
}

export function filmRenderRequest(
  draft: StudioDraft,
  palette: StudioPalette,
  audioBytes: Buffer,
): FilmRenderInput {
  const locked = draft.locked!
  const audio = draft.audio!
  return {
    title: draft.title,
    ...layoutVariant(draft, palette),
    scenes: draft.scenes,
    captions: locked.captions,
    frames: locked.frames,
    fps: locked.fps,
    width: STUDIO_WIDTH,
    height: STUDIO_HEIGHT,
    palette,
    audio: audioBytes,
    audioContentType: audio.contentType,
    audioFileName: audio.fileName,
  }
}

export function exportBundle(
  draft: StudioDraft,
  bookId: string,
  palette: StudioPalette,
  audioBytes: Buffer,
  pageSlots?: readonly PageSlot[],
): { srtBytes: Buffer; zipBytes: Buffer } {
  const locked = draft.locked!
  const srtBytes = Buffer.from(buildSrt(locked.captions, locked.fps), 'utf8')
  const zipBytes = buildProjectZip({ bookId, draft, palette, srtBytes, audioBytes, pageSlots })
  return { srtBytes, zipBytes }
}

export function exportNames(draft: StudioDraft): { film: string; srt: string; project: string } {
  return {
    film: `${draft.id}-${draft.revision}-film.mp4`,
    srt: `${draft.id}-${draft.revision}.srt`,
    project: `${draft.id}-${draft.revision}-project.zip`,
  }
}

export async function verifiedSourceAudio(
  platform: BookStudioPlatformService,
  caller: BookStudioCaller,
  audio: CreationVoice,
): Promise<Buffer> {
  const bytes = await platform.downloadTransfer(caller, audio.versionId, audio.byteSize)
  if (bytes.length !== audio.byteSize || sha256Hex(bytes) !== audio.sha256) {
    throw new BookError('BOOK_RENDER_FAILED', '原配音文件与绑定快照不一致，请重新绑定配音。')
  }
  return bytes
}

function visualSources({ gallery, gallerySummary, styleIds, referenceVideo }: StudioDraft) {
  return gallery || styleIds.length || referenceVideo
    ? {
        visualSources: {
          ...(gallery ? { gallery } : {}),
          ...(gallerySummary ? { gallerySummary } : {}),
          styleIds,
          referenceVideo,
        },
      }
    : {}
}
type ProjectSnapshot = {
  pageSlots: readonly PageSlot[] | undefined
  bookId: string
  draft: StudioDraft
  palette: StudioPalette
}

function projectManifest(input: ProjectSnapshot): Record<string, unknown> {
  const draft = input.draft
  const locked = draft.locked!
  const palette = input.palette
  return {
    bookId: input.bookId,
    draftId: draft.id,
    ...visualSources(draft),
    revision: draft.revision,
    title: draft.title,
    ...layoutVariant(draft, palette),
    script: draft.script,
    category: draft.category,
    pageRefs: draft.pageRefs,
    fps: locked.fps,
    width: STUDIO_WIDTH,
    height: STUDIO_HEIGHT,
    frames: locked.frames,
    duration: locked.duration,
    palette: {
      option: palette.option,
      label: palette.label,
      bg: palette.bg,
      ink: palette.ink,
      accent: palette.accent,
      paper: palette.paper,
    },
    locked,
    scenes: draft.scenes,
    ...(input.pageSlots ? { pageSlots: input.pageSlots } : {}),
    approved: draft.approved,
    captions: locked.captions,
  }
}

function buildProjectZip(
  input: ProjectSnapshot & {
    srtBytes: Buffer
    audioBytes: Buffer
  },
): Buffer {
  const manifest = projectManifest(input)
  const draft = input.draft
  return zipProject([
    { name: 'data.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') },
    { name: 'subtitles.srt', data: input.srtBytes },
    { name: zipAudioName(draft.audio!.contentType), data: input.audioBytes },
    { name: 'script.txt', data: Buffer.from(draft.script, 'utf8') },
  ])
}

export async function uploadExportArtifacts(
  platform: BookStudioPlatformService,
  caller: BookStudioCaller,
  input: {
    bookId: string
    draftId: string
    exportId: string
    names: { film: string; srt: string; project: string }
    rendered: FilmRenderOutput
    srtBytes: Buffer
    zipBytes: Buffer
  },
): Promise<{ film: string; srt: string; zip: string }> {
  const film = await platform.upload(caller, {
    bytes: input.rendered.bytes,
    fileName: input.names.film,
    contentType: 'video/mp4',
    retentionClass: 'result',
  })
  const srt = await platform.upload(caller, {
    bytes: input.srtBytes,
    fileName: input.names.srt,
    contentType: 'application/x-subrip',
    retentionClass: 'result',
  })
  const zip = await platform.upload(caller, {
    bytes: input.zipBytes,
    fileName: input.names.project,
    contentType: 'application/zip',
    retentionClass: 'result',
  })
  const suffix = `${input.bookId}:${input.draftId}:${input.exportId}`
  await platform.acquireHold(caller, film.versionId, `book-film:${suffix}`)
  await platform.acquireHold(caller, srt.versionId, `book-srt:${suffix}`)
  await platform.acquireHold(caller, zip.versionId, `book-project:${suffix}`)
  return { film: film.versionId, srt: srt.versionId, zip: zip.versionId }
}

export function buildExportEntry(input: {
  draft: StudioDraft
  palette: StudioPalette
  audioVersionId: string
  rendered: FilmRenderOutput & { initialSound?: CreationVoice }
  unique: number
  srtBytes: Buffer
  zipBytes: Buffer
  exportId: string
  names: { film: string; srt: string; project: string }
  versions: { film: string; srt: string; zip: string }
  now: Date
  creation?: StudioCreationExport
}): StudioExport {
  const draft = input.draft
  return {
    id: input.exportId,
    ...visualSources(draft),
    file: input.names.film,
    srt: input.names.srt,
    source: input.audioVersionId,
    ...(draft.scenes[0]?.creationSound && input.rendered.initialSound
      ? { creationSound: draft.scenes[0].creationSound }
      : {}),
    ...(input.rendered.initialSound ? { initialSound: input.rendered.initialSound } : {}),
    project: input.names.project,
    created: input.now.toISOString(),
    revision: draft.revision,
    sha256: sha256Hex(input.rendered.bytes),
    motionCheck: {
      unique: input.unique,
      scenes: draft.scenes.length,
      palette: input.palette.option,
    },
    filmVersionId: input.versions.film,
    srtVersionId: input.versions.srt,
    zipVersionId: input.versions.zip,
    srtSha256: sha256Hex(input.srtBytes),
    zipSha256: sha256Hex(input.zipBytes),
    duration: input.rendered.duration,
    frames: draft.locked!.frames,
    width: STUDIO_WIDTH,
    height: STUDIO_HEIGHT,
    fps: STUDIO_FPS,
    ...(input.creation === undefined ? {} : { creation: input.creation }),
  }
}

export async function creationFilmAudio<
  T extends Pick<FilmRenderInput, 'audio' | 'audioContentType' | 'audioFileName'>,
>(request: T, plan: SoundSnapshot, effects: ReadonlyMap<string, Buffer>, explicit: boolean): Promise<T> {
  const workspace = await openMediaWorkspace()
  try {
    const path = join(workspace.media.inputRoot, 'voice.bin')
    await writeFile(path, request.audio, { mode: 0o444 })
    const voice = await decodePcm(workspace.media, path, {
      label: '解码创作配音',
      maxOutputBytes: pcmCap(plan.timeline.durationSeconds),
      errorCode: 'SOUND_VOICE_MISSING',
    })
    if (!voice.some((sample) => sample !== 0)) {
      if (explicit) throw new BookError('BOOK_RENDER_FAILED', '配音为空，无法核对混音。')
      return request
    }
    const externalTracks = await decodeEffects(workspace.media, plan, effects)
    const { mixed } = mixSound({ plan, voice, externalTracks })
    return {
      ...request,
      audio: encodeWavPcm16(mixed, SAMPLE_RATE, CHANNELS),
      audioContentType: 'audio/wav',
      audioFileName: 'mix.wav',
    }
  } finally {
    await closeMediaWorkspace(workspace)
  }
}
