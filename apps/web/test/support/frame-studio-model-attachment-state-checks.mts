import assert from 'node:assert/strict'
import {
  addCurrentAttachment,
  addStaticAttachment,
  jobAttachmentOf,
  renumberAttachments,
  replaceAttachmentsForVersion,
  validationFailureOf,
  MAX_STUDIO_ATTACHMENTS,
} from '../../lib/frame-studio-attachments.ts'
import { frameMarker } from '../../lib/frame-studio-rational.ts'
import { jpegBytes, pngBytes, staticState, webpBytes } from './frame-studio-model-fixtures.mts'

function addCurrentAndStatic() {
  let state = staticState()
  assert.equal(state.items[0]?.sequence, 1)
  assert.equal(state.items[0]?.marker, '[cy-frame seq=1 seconds=0.000 version=astv_1]')
  const current = addCurrentAttachment(state, {
    id: 'current-1',
    bytes: jpegBytes(),
    width: 1280,
    height: 720,
    savedSeconds: '0.042',
    versionId: 'astv_1',
    fileName: 'clip.mp4',
    displayWidth: 1920,
    displayHeight: 1080,
  })
  assert.equal(current.ok, true)
  if (!current.ok) throw new Error('current add failed')
  state = current.state
  assert.equal(state.items.length, 2)
  assert.equal(state.items[1]?.kind, 'current')
  assert.equal(state.items[1]?.sequence, 2)
  assert.equal(state.items[1]?.marker, '[cy-frame seq=2 seconds=0.042 version=astv_1]')
  assert.equal(state.items[1]?.label, '0.04s · clip.mp4')
  assert.equal(validationFailureOf(state.items), undefined)

  const second = addStaticAttachment(state, {
    id: 'static-2',
    fileName: 'note.webp',
    declaredType: 'image/webp',
    bytes: webpBytes(),
    width: 640,
    height: 360,
    seconds: '0.042',
    versionId: 'astv_1',
    sourceFileName: 'clip.mp4',
  })
  assert.equal(second.ok, true)
  if (!second.ok) throw new Error('second add failed')
  state = second.state
  assert.deepEqual(
    state.items.map((entry) => [entry.kind, entry.sequence, entry.id]),
    [
      ['static', 1, 'static-1'],
      ['static', 2, 'static-2'],
      ['current', 3, 'current-1'],
    ],
  )
  assert.equal(state.items[2]?.marker, '[cy-frame seq=3 seconds=0.042 version=astv_1]')
  return { state, currentItem: current.item }
}

function assertAttachmentLimitAndSequencing(state: ReturnType<typeof staticState>): void {
  assert.equal(state.items.length, MAX_STUDIO_ATTACHMENTS)
  const fourth = addStaticAttachment(state, {
    id: 'static-3',
    fileName: 'fourth.png',
    declaredType: 'image/png',
    bytes: pngBytes(),
    width: 640,
    height: 360,
    seconds: '0.042',
    versionId: 'astv_1',
    sourceFileName: 'clip.mp4',
  })
  assert.equal(fourth.ok, false)
  if (!fourth.ok) assert.equal(fourth.code, 'ATTACHMENT_LIMIT')

  const removedCurrent = { items: state.items.filter((entry) => entry.kind !== 'current') }
  assert.equal(validationFailureOf(removedCurrent.items), undefined)
  const bad = {
    items: [...removedCurrent.items, { ...state.items[2]!, id: 'current-bogus', sequence: 2 }],
  }
  assert.equal(validationFailureOf(bad.items)?.code, 'DUPLICATE_SEQUENCE')

  const renumbered = renumberAttachments(removedCurrent.items)
  assert.deepEqual(
    renumbered.map((entry) => entry.sequence),
    [1, 2],
  )
  const duplicateId = validationFailureOf([
    ...removedCurrent.items.slice(0, 2),
    { ...removedCurrent.items[0]!, sequence: 3, marker: frameMarker(3, '0.000', 'astv_1') },
  ])
  assert.equal(duplicateId?.code, 'DUPLICATE_ID')
}

function assertReplacementAndPayload(
  state: ReturnType<typeof staticState>,
  currentItem: Parameters<typeof jobAttachmentOf>[0],
): void {
  const removedCurrent = { items: state.items.filter((entry) => entry.kind !== 'current') }
  const wrongDims = addCurrentAttachment(removedCurrent, {
    id: 'current-wrong',
    bytes: jpegBytes(),
    width: 1920,
    height: 1080,
    savedSeconds: '0.042',
    versionId: 'astv_1',
    fileName: 'clip.mp4',
    displayWidth: 1920,
    displayHeight: 1080,
  })
  assert.equal(wrongDims.ok, false)
  if (!wrongDims.ok) assert.equal(wrongDims.code, 'SCREENSHOT_DIMENSIONS_INVALID')

  const replaced = replaceAttachmentsForVersion(
    {
      items: state.items.map((entry) => ({
        ...entry,
        versionId: entry.id === 'static-1' ? 'astv_old' : 'astv_1',
      })),
    },
    'astv_1',
    'clip.mp4',
  )
  assert.equal(replaced.dropped, 1)
  assert.equal(replaced.state.items.length, 2)
  assert.deepEqual(
    replaced.state.items.map((entry) => entry.sequence),
    [1, 2],
  )
  const payload = jobAttachmentOf(currentItem)
  assert.equal(payload.sequence, 2)
  assert.equal(payload.marker, currentItem.marker)
}

export function assertAttachmentStatePolicy(): void {
  const { state, currentItem } = addCurrentAndStatic()
  assertAttachmentLimitAndSequencing(state)
  assertReplacementAndPayload(state, currentItem)
}
