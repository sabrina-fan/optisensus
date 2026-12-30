import { Readable } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { isDeepStrictEqual } from 'node:util'
import { requireWriteAccess } from './book-creation-catalog.ts'
import { searchActions } from './book-creation-cc0.ts'
import { creationSoundPlan } from './book-creation-sound.ts'
import { sha256Hex } from './book-http-support.ts'
import type { BookStudioRuntime, ServiceScope } from './book-studio-runtime.ts'
import { BookError } from './books/errors.ts'
import type { StudioDraft, StudioScene, CreationSound } from './books/studio-types.ts'
import { SOUND_MAX_EXTERNAL_SOUNDS } from './sound/constants.ts'
import type { SoundSnapshot } from './sound/types.ts'
import { isApprovedProfile } from './sound/values.ts'

type Context = { runtime: BookStudioRuntime; scope: ServiceScope }
type Clip = Awaited<ReturnType<BookStudioRuntime['bundles']['sharedCySounds']>>[number]
function unavailable(): never {
  throw new BookError('BOOK_CREATION_SOURCE_UNAVAILABLE', '原选音效已变更或不再可用，请重新创作。')
}

function snapshot(c: Clip, actionId: string): CreationSound['externalSounds'][number] {
  return {
    actionId,
    assetId: c.id,
    versionId: c.versionId,
    fileName: c.key,
    contentType: c.audio.contentType,
    sha256: c.audio.sha256,
    byteSize: c.audio.bytes,
    source: c.source,
    author: c.author,
    license: 'CC0-1.0',
  }
}

async function catalog(
  { runtime, scope }: Context,
  plan: SoundSnapshot,
  ids?: Set<string>,
  includeExternal = true,
) {
  await requireWriteAccess(runtime, scope)
  const kinds = new Set(plan.cues.map((c) => c.kind))
  return runtime.bundles.sharedCySounds(scope, kinds, ids, includeExternal).catch(unavailable)
}

function match(plan: SoundSnapshot, clips: Clip[], hits: Set<string>) {
  const chosen: CreationSound['externalSounds'] = []
  const used = new Map<string, number>()
  for (const cue of plan.cues) {
    const rank = (c: Clip) =>
      (used.get(c.key) ?? 0) * 2 +
      (c.origin === 'cy-cc0' ? 0 : 1) +
      (hits.has(c.source) ? 0 : 1) +
      (c.seconds === null ? 1 : Math.min(1, Math.abs(c.seconds - cue.durationSeconds)))
    const best = clips
      .filter((c) => c.kinds.includes(cue.kind))
      .sort((a, b) => rank(a) - rank(b) || a.key.localeCompare(b.key))[0]
    if (!best) continue
    chosen.push(snapshot(best, cue.actionId))
    used.set(best.key, (used.get(best.key) ?? 0) + 1)
    if (chosen.length === SOUND_MAX_EXTERNAL_SOUNDS) break
  }
  return chosen
}

export async function freezeCreationSound(
  ctx: Context,
  draft: StudioDraft,
  scenes: StudioScene[],
  request: Record<string, unknown>,
) {
  const profile = request.soundProfile
  if (profile === undefined) return scenes
  if (!isApprovedProfile(profile) || !scenes[0]) unavailable()
  const setting: CreationSound = { profile, search: 'disabled', externalSounds: [] }
  const frozen = [{ ...scenes[0], creationSound: setting }, ...scenes.slice(1)]
  const plan = creationSoundPlan({ ...draft, scenes: frozen })
  if (!plan) unavailable()
  if (plan.cues.length) {
    const { search, clips, hits } = await selectSounds(ctx, plan, request.soundOnline === true)
    setting.search = search
    setting.externalSounds = match(plan, clips, hits)
  }
  return frozen
}

// 缓存命中同样核对当前在架版本。撤架或换版时不能重新抽样或沿用旧字节。
export async function authorizedEffects(ctx: Context, plan: SoundSnapshot) {
  const bytes = new Map<string, Buffer>()
  for (const { clip, e } of await verifyFrozenEffects(ctx, plan)) {
    if (bytes.has(e.sha256)) continue
    const response = await clip.read().catch(unavailable)
    if (response.status !== 200 || !(response.body instanceof Readable)) unavailable()
    const data = await buffer(response.body).catch(unavailable)
    if (data.length !== e.byteSize || sha256Hex(data) !== e.sha256) unavailable()
    bytes.set(e.sha256, data)
  }
  return bytes
}

async function verifyFrozenEffects(ctx: Context, plan: SoundSnapshot) {
  if (!plan.externalSounds.length) return []
  const matches = []
  const clips = await catalog(ctx, plan, new Set(plan.externalSounds.map((e) => e.assetId)))
  for (const e of plan.externalSounds) {
    const clip = clips.find((c) => c.id === e.assetId)
    if (
      !clip ||
      !isDeepStrictEqual(snapshot(clip, e.actionId), e) ||
      !plan.cues.some((c) => c.actionId === e.actionId && clip.kinds.includes(c.kind))
    )
      unavailable()

    matches.push({ clip, e })
  }
  return matches
}

export async function recheckCreationSound(ctx: Context, draft: StudioDraft) {
  if (!draft.scenes[0]?.creationSound) return
  const plan = creationSoundPlan(draft)
  if (!plan) unavailable()
  if (plan.externalSounds.length) await verifyFrozenEffects(ctx, plan)
  else await requireWriteAccess(ctx.runtime, ctx.scope)
}

async function selectSounds(ctx: Context, plan: SoundSnapshot, soundOnline: boolean) {
  const clips = await catalog(ctx, plan, undefined, soundOnline)
  const catalogStatus = soundOnline ? await ctx.runtime.bundles.soundCatalogStatus().catch(() => null) : null
  let search: CreationSound['search'] = 'disabled'
  const hits = new Set<string>()
  if (soundOnline && catalogStatus?.configured && catalogStatus.state !== 'disabled') {
    search = catalogStatus.fixture
      ? 'fixture'
      : catalogStatus.state === 'ready'
        ? 'catalog'
        : catalogStatus.state
    for (const clip of clips.filter((c) => c.origin === 'cy-cc0')) hits.add(clip.source)
  } else {
    const searched = await searchActions(soundOnline, plan.cues)
    search = searched.search
    for (const hit of searched.hits) hits.add(hit)
  }
  return { search, clips, hits }
}
