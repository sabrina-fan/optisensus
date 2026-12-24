import assert from 'node:assert/strict'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertGalleryFailure,
  assertNoGalleryLeak,
  createClip,
  entryMedia,
  listClips,
  listEntries,
  readEntry,
} from './gallery-http-client.mts'
import {
  authorized,
  clipBody,
  entryKeys,
  seedEntries,
  unauthorized,
  type SeededEntries,
} from './gallery-http-fixtures.mts'
import type { GalleryClipView } from './gallery-http-types.mts'

export type SeededClips = {
  ready: GalleryClipView
  unauthorized: GalleryClipView
  expired: GalleryClipView
  forDelete: GalleryClipView
}

function entryOf(entries: SeededEntries, key: keyof SeededEntries) {
  const entry = entries[key]
  assert.ok(entry, `缺少图鉴条目 ${key}`)
  return entry
}

async function verifyEntryListModes(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const all = await listEntries(ctx, group)
  assert.deepEqual(all.map((entry) => entry.entryId).sort(), [...entryKeys].sort())
  const references = await listEntries(ctx, group, { mode: 'reference' })
  assert.deepEqual(
    references.map((entry) => entry.entryId),
    ['OPUS-001'],
  )
  const styles = await listEntries(ctx, group, { mode: 'style' })
  assert.deepEqual(styles.map((entry) => entry.entryId).sort(), [
    'ADAPTED-001',
    'ESCAPE-001',
    'HUB-EXAMPLE',
    'LOCAL-PET-HOOK',
    'OPUS-001',
  ])
  const opusLibrary = await listEntries(ctx, group, { library: 'opus' })
  assert.deepEqual(
    opusLibrary.map((entry) => entry.entryId),
    ['OPUS-001'],
  )
  assert.equal((await listEntries(ctx, group, { library: 'opus', mode: 'style' })).length, 1)
  assert.equal((await listEntries(ctx, group, { library: 'local', mode: 'reference' })).length, 0)
}

async function verifyEntryFields(entries: SeededEntries): Promise<void> {
  const opus = entryOf(entries, 'OPUS-001')
  assert.equal(opus.referenceAllowed, true)
  assert.equal(opus.styleBindable, true)
  assert.equal(opus.cover.label, '原库封面')
  assert.equal(opus.preview?.label, '原库样片')
  assert.equal(opus.previewSource, 'source')
  assert.deepEqual(opus.authorization, authorized('LIC-OPUS-001'))
  const local = entryOf(entries, 'LOCAL-PET-HOOK')
  assert.equal(local.referenceAllowed, false)
  assert.equal(local.styleBindable, true)
  assert.equal(local.preview, null)
  assert.equal(local.cover.label, '示意封面')
  assert.equal(local.authorizationActive, true)
  const adapted = entryOf(entries, 'ADAPTED-001')
  assert.equal(adapted.referenceAllowed, false)
  assert.equal(adapted.styleBindable, true)
  assert.equal(adapted.preview?.label, '旧版近似演示')
  const hub = entryOf(entries, 'HUB-EXAMPLE')
  assert.equal(hub.referenceAllowed, false)
  assert.equal(hub.preview?.label, '本地演示')
  const denied = entryOf(entries, 'UNAUTHORIZED-001')
  assert.equal(denied.authorizationActive, false)
  assert.equal(denied.referenceAllowed, false)
  assert.equal(denied.styleBindable, false)
  const expiredEntry = entryOf(entries, 'EXPIRED-001')
  assert.equal(expiredEntry.authorizationActive, false)
  assert.equal(expiredEntry.referenceAllowed, false)
  assert.equal(expiredEntry.styleBindable, false)
}

async function verifyEntryReadAndMedia(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const read = await readEntry(ctx, group, 'OPUS-001')
  assert.equal(read.status, 200)
  assertNoGalleryLeak(read)
  const body = read.body as { entry: { entryId: string; name: string } }
  assert.equal(body.entry.entryId, 'OPUS-001')
  assert.equal(body.entry.name, '原库参考样片')
  const missing = await readEntry(ctx, group, 'NO-SUCH-ENTRY')
  assertGalleryFailure(missing, 404, 'GALLERY_ENTRY_NOT_FOUND')
  const opusCover = await entryMedia(ctx, group, 'OPUS-001', 'cover')
  const opusPreview = await entryMedia(ctx, group, 'OPUS-001', 'preview')
  for (const media of [opusCover, opusPreview]) {
    assert.equal(media.status, 200, media.text)
    assert.match(media.headers.get('content-type') ?? '', /^image\/svg\+xml/u)
    assert.match(media.headers.get('cache-control') ?? '', /no-store/u)
    assert.equal(media.headers.get('x-content-type-options'), 'nosniff')
    assertNoGalleryLeak(media)
  }
  assert.ok(opusCover.text.includes('原库封面'))
  assert.ok(opusPreview.text.includes('可引用样片'))
  assert.ok(opusPreview.text.includes('原库样片'))
  assert.notEqual(opusCover.text, opusPreview.text)
  assert.equal((await entryMedia(ctx, group, 'OPUS-001', 'cover')).text, opusCover.text)
  const localPreview = await entryMedia(ctx, group, 'LOCAL-PET-HOOK', 'preview')
  assertGalleryFailure(localPreview, 404, 'GALLERY_MEDIA_NOT_FOUND')
  assert.equal((localPreview.body as { message: string }).message, '找不到已登记的图鉴素材')
  const badField = await entryMedia(ctx, group, 'OPUS-001', 'other')
  assertGalleryFailure(badField, 404, 'GALLERY_MEDIA_NOT_FOUND')
  const escapeCover = await entryMedia(ctx, group, 'ESCAPE-001', 'cover')
  assert.equal(escapeCover.status, 200)
  assert.ok(!escapeCover.text.includes('<script>'))
  assert.ok(escapeCover.text.includes('&lt;script&gt;'))
}

export async function verifyEntryCatalog(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<SeededEntries> {
  const entries = await seedEntries(ctx, group)
  assert.deepEqual(Object.keys(entries).sort(), [...entryKeys].sort())
  await verifyEntryFields(entries)
  await verifyEntryListModes(ctx, group)
  await verifyEntryReadAndMedia(ctx, group)
  return entries
}

export async function seedClips(
  ctx: PermissionContext,
  group: SyntheticGroup,
  projectId: string,
): Promise<SeededClips> {
  const ready = await createClip(
    ctx,
    group,
    projectId,
    clipBody({ title: '历史成片甲', version: 3, authorization: authorized('LIC-CLIP-A') }),
  )
  const unauthorizedClip = await createClip(
    ctx,
    group,
    projectId,
    clipBody({ title: '未授权历史成片', version: 1, authorization: unauthorized('历史未授权') }),
  )
  const expiredClip = await createClip(
    ctx,
    group,
    projectId,
    clipBody({
      title: '过期历史成片',
      version: 2,
      authorization: authorized('LIC-CLIP-E', '2020-01-01T00:00:00.000Z'),
    }),
  )
  const forDelete = await createClip(
    ctx,
    group,
    projectId,
    clipBody({ title: '待删历史成片', version: 1, authorization: authorized('LIC-CLIP-D') }),
  )
  assert.match(ready.clipId, /^hst_/u)
  assert.equal(ready.status, 'ready')
  assert.equal(ready.referenceAllowed, true)
  assert.equal(ready.authorizationActive, true)
  assert.equal(unauthorizedClip.referenceAllowed, false)
  assert.equal(expiredClip.referenceAllowed, false)
  const clips = await listClips(ctx, group, projectId)
  assert.equal(clips.length, 4)
  assert.deepEqual(
    clips.map((clip) => clip.clipId).sort(),
    [ready.clipId, unauthorizedClip.clipId, expiredClip.clipId, forDelete.clipId].sort(),
  )
  return { ready, unauthorized: unauthorizedClip, expired: expiredClip, forDelete }
}
