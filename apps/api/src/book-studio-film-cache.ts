import type { LoadedStudio, BookStudioRuntime } from './book-studio-runtime.js'
import type { StudioPalette } from './books/studio.js'
import { filmRenderRequest } from './book-studio-finalize-support.js'
import { casGet, casKeyOf, casPut } from './book-creation-cas.js'
import { canonicalJson } from './books/creation-free.js'
import { sha256Hex } from './book-http-support.js'

export type CachedFilm = {
  bytes: Buffer
  duration: number
  frames: number
  width: number
  height: number
  fps: number
}

function filmKeyOf(
  bookId: string,
  draft: LoadedStudio['state']['drafts'][number],
  palette: StudioPalette,
  audio: { sha256: string; byteSize: number; contentType: string },
): string {
  const content = canonicalJson({
    bookId,
    title: draft.title,
    scenes: draft.scenes,
    captions: draft.locked!.captions,
    frames: draft.locked!.frames,
    fps: draft.locked!.fps,
    audio: [audio.sha256, audio.byteSize, audio.contentType],
    palette: palette.option,
  })
  return casKeyOf('film:v1', [sha256Hex(Buffer.from(content))])
}

function decodeFilm(bytes: Buffer): CreationFilmlike | null {
  const newline = bytes.indexOf(0x0a)
  if (newline <= 0) return null
  try {
    const header = JSON.parse(bytes.subarray(0, newline).toString('utf8')) as Record<string, unknown>
    if (
      typeof header.duration !== 'number' ||
      typeof header.frames !== 'number' ||
      typeof header.width !== 'number' ||
      typeof header.height !== 'number' ||
      typeof header.fps !== 'number'
    ) {
      return null
    }
    return {
      bytes: bytes.subarray(newline + 1),
      duration: header.duration,
      frames: header.frames,
      width: header.width,
      height: header.height,
      fps: header.fps,
    }
  } catch {
    return null
  }
}

type CreationFilmlike = CachedFilm

function encodeFilm(rendered: CreationFilmlike): Buffer {
  const header = Buffer.from(
    JSON.stringify({
      duration: rendered.duration,
      frames: rendered.frames,
      width: rendered.width,
      height: rendered.height,
      fps: rendered.fps,
    }),
    'utf8',
  )
  return Buffer.concat([header, Buffer.from([0x0a]), rendered.bytes])
}

export async function cachedFilm(input: {
  runtime: BookStudioRuntime
  bookId: string
  draft: LoadedStudio['state']['drafts'][number]
  palette: StudioPalette
  audioBytes: Buffer
}): Promise<CreationFilmlike> {
  const draft = input.draft
  const key = filmKeyOf(input.bookId, draft, input.palette, draft.audio!)
  const cached = await casGet(key).catch(() => null)
  if (cached !== null) {
    const decoded = decodeFilm(cached)
    if (decoded !== null) return decoded
  }
  const rendered = await input.runtime.renderer.renderFilm(
    filmRenderRequest(draft, input.palette, input.audioBytes),
  )
  await casPut(key, encodeFilm(rendered)).catch(() => false)
  return rendered
}
