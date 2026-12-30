import { studioFootage } from './book-creation-footage.js'
import { authorizedEffects, recheckCreationSound } from './book-creation-foley.ts'
import type { StudioPages } from './book-studio-pages.js'
import type { LoadedStudio, BookStudioRuntime, ServiceScope } from './book-studio-runtime.js'
import type { StudioPalette } from './books/studio.js'
import { voiceSource, type CreationVoice } from './book-creation-voice.js'
import { creationSoundPlan } from './book-creation-sound.js'
import { creationFilmAudio, filmRenderRequest, layoutVariant } from './book-studio-finalize-support.js'
import { casGet, casKeyOf, casPut } from './book-creation-cas.js'
import { canonicalJson } from './books/creation-free.js'
import { sha256Hex } from './book-http-support.js'
import { bookFilmPolicyFingerprint } from './book-studio-cache-policy.js'

export type CachedFilm = {
  initialSound?: CreationVoice
  bytes: Buffer
  duration: number
  frames: number
  width: number
  height: number
  fps: number
}

function filmKeyOf({ scope, bookId, draft, palette, pages }: FilmCacheInput, planDigest?: string): string {
  const audio = draft.audio!
  const content = canonicalJson({
    bookId,
    title: draft.title,
    ...(planDigest ? { sound: { recipe: 'creation-mix-v1', planDigest } } : {}),
    pageDigest: pages?.digest ?? null,
    scenes: draft.scenes,
    captions: draft.locked!.captions,
    frames: draft.locked!.frames,
    fps: draft.locked!.fps,
    audio: [audio.sha256, audio.byteSize, audio.contentType],
    palette,
    ...layoutVariant(draft, palette),
  })
  const contentDigest = sha256Hex(Buffer.from(content))
  const policyFingerprint = bookFilmPolicyFingerprint({
    scope,
    bookId,
    contentDigest,
    audio,
    paletteOption: palette.option,
  })
  return casKeyOf('film:v3', [contentDigest, policyFingerprint])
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

type FilmCacheInput = {
  runtime: BookStudioRuntime
  scope: ServiceScope
  bookId: string
  draft: LoadedStudio['state']['drafts'][number]
  palette: StudioPalette
  pages?: StudioPages
  audioBytes: Buffer
}
export async function cachedFilm(input: FilmCacheInput): Promise<CreationFilmlike> {
  const draft = input.draft
  await studioFootage(input, draft.scenes)
  const plan = creationSoundPlan(draft)
  // 授权后的本次绑定随成片保存，不能从缓存头或媒体标签恢复原配音。
  const binding = plan ? { initialSound: voiceSource(draft.audio!) } : {}
  const effects = plan ? await authorizedEffects(input, plan) : new Map<string, Buffer>()
  const key = filmKeyOf(input, plan?.planDigest)
  const cached = await casGet(key).catch(() => null)
  if (cached !== null) {
    const decoded = decodeFilm(cached)
    if (decoded !== null) {
      await recheckCreationSound(input, draft)
      return { ...decoded, ...binding }
    }
  }
  const footage = await studioFootage(input, draft.scenes, true)
  const request = {
    ...(footage.size ? { footage } : {}),
    ...filmRenderRequest(draft, input.palette, input.audioBytes),
    ...(input.pages ? { pages: input.pages } : {}),
  }
  const rendered = await input.runtime.renderer.renderFilm(
    plan ? await creationFilmAudio(request, plan, effects, !!draft.scenes[0]?.creationSound) : request,
  )
  await recheckCreationSound(input, draft)
  await studioFootage(input, draft.scenes)
  await casPut(key, encodeFilm(rendered)).catch(() => false)
  return { ...rendered, ...binding }
}
