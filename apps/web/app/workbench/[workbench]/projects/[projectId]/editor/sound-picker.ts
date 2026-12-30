import { bundleClient, type BundleResource, type BundleSummary } from '../../../../../../lib/bundles.ts'
import type { SoundDraft, SoundPreviewCue } from '../../../../../../lib/sound-draft-types.ts'
import { createExternalDraft, previewCuesOf } from '../../../../../../lib/sound-model.ts'
import type { SoundSnapshot } from '../../../../../../lib/sound-types.ts'
import { projectMedia, readMedia } from '../../../../../../lib/cy-assets.ts'

// The revision limit includes manually registered sounds and the music track.
const capacity = 40
export function openCues(plan: SoundSnapshot | null, draft: SoundDraft) {
  if (!plan || draft.externalSounds.length >= capacity) return []
  return previewCuesOf(plan, draft).filter((cue) => cue.builtin)
}

function sharedSound(row: BundleSummary) {
  return row.source === 'cy' && row.kind === 'cy-sound' && row.visibility === 'shared'
}

function approved(row: BundleResource) {
  const { source, author, license, role } = row.payload
  const media = row.media.find((item) => item.key === 'audio')
  if (
    !sharedSound(row) ||
    role !== 'effect' ||
    typeof source !== 'string' ||
    !source.trim() ||
    typeof author !== 'string' ||
    !author.trim() ||
    license !== 'CC0-1.0' ||
    !media
  )
    return null
  return { source, author, license, media }
}

export async function materialize(
  workspace: string,
  project: string,
  item: BundleResource,
  current: () => boolean,
) {
  const info = approved(item)
  if (!info) throw new Error('声音授权不完整')
  const blob = await readMedia(workspace, item, 'audio')
  if (!current()) throw new Error('工程已更新')
  const asset = await projectMedia(workspace, project, item, blob, 'audio')
  return (actionId: string) =>
    createExternalDraft(
      'bundle-' + actionId,
      actionId,
      {
        ...asset,
        id: asset.assetId,
        name: item.title,
        contentType: blob.type,
        sha256: info.media.sha256,
        byteSize: blob.size,
      },
      info,
    )
}

function relevant(row: BundleSummary, cues: SoundPreviewCue[]) {
  if (!sharedSound(row) || !row.mediaCount) return false
  // Indexed WAV keys carry the family. Other names require the published metadata.
  const family = /^library\.([a-z]+)-[a-f0-9]{15}\.wav$/u.exec(row.key)?.[1]
  return !family || cues.some((c) => c.kind === family)
}

async function catalog(workspace: string, cues: SoundPreviewCue[], current: () => boolean) {
  const api = bundleClient(workspace, 'cy')
  const { items, canWrite } = await api.list()
  if (!canWrite) throw new Error('当前没有编辑权限')
  const rows = items.filter((row) => relevant(row, cues))
  const result: BundleResource[] = []
  for (let i = 0; i < rows.length; i += 4) {
    if (!current()) throw new Error('工程已更新')
    const group = await Promise.all(
      rows.slice(i, i + 4).map(async (row) => {
        const item = await api.detail(row.id)
        if (item.key !== row.key || item.version !== row.version || item.revision !== row.revision)
          throw new Error('声音版本已更新')
        return item
      }),
    )
    result.push(...group.filter(approved))
  }
  return result
}

function rank(item: BundleResource, cue: SoundPreviewCue, used: Map<string, number>) {
  const { seconds } = item.payload
  const delta = typeof seconds === 'number' ? Math.abs(seconds - cue.durationSeconds) : 1
  return (used.get(item.key) ?? 0) * 2 + Math.min(1, delta)
}

export async function matchSounds(
  workspace: string,
  project: string,
  cues: SoundPreviewCue[],
  draft: SoundDraft,
  current: () => boolean,
) {
  const pool = await catalog(workspace, cues, current)
  const used = new Map<string, number>()
  const assets = new Map<string, Awaited<ReturnType<typeof materialize>>>()
  const additions = []
  for (const cue of cues) {
    if (additions.length + draft.externalSounds.length >= capacity) break
    const choices = pool.filter((item) => item.payload.kind === cue.kind)
    choices.sort((a, b) => rank(a, cue, used) - rank(b, cue, used) || a.key.localeCompare(b.key))
    const item = choices[0]
    if (!item) continue
    if (!current()) throw new Error('工程已更新')
    const build = assets.get(item.id) ?? (await materialize(workspace, project, item, current))
    assets.set(item.id, build)
    used.set(item.key, (used.get(item.key) ?? 0) + 1)
    additions.push(build(cue.actionId))
  }
  return additions
}
