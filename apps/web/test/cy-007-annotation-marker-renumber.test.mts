import assert from 'node:assert/strict'
import { test } from 'node:test'
import { removeDraftAttachment } from '../lib/edit-revision-model.ts'
import type { DraftAttachmentItem, RevisionDraftState } from '../lib/edit-revision-types.ts'

function attachment(input: {
  id: string
  sequence: number
  seconds: string
  savedSeconds: string
  versionId: string
  marker: string
}): DraftAttachmentItem {
  return {
    id: input.id,
    kind: 'player_capture',
    assetId: `asset-${input.id}`,
    sequence: input.sequence,
    seconds: input.seconds,
    savedSeconds: input.savedSeconds,
    versionId: input.versionId,
    sourceVersionId: 'video-current',
    fileName: `capture-${input.savedSeconds}.jpg`,
    marker: input.marker,
    label: `${input.savedSeconds}s · capture.jpg`,
    contentType: 'image/jpeg',
    byteSize: 1200,
    width: 640,
    height: 360,
    isHistorical: false,
  }
}

function draftOf(attachments: DraftAttachmentItem[]): RevisionDraftState {
  return {
    body: `画面偏色 ${attachments.map((item) => item.marker).join(' ')}`,
    targetRevision: 2,
    targetFlowVersion: 4,
    attachments,
  }
}

test('移除播放器附图后，其余标记只改序号并保留已绑定的三位时间码，不留下残缺标记', () => {
  const first = attachment({
    id: 'cap-1',
    sequence: 1,
    seconds: '1.25',
    savedSeconds: '1.250',
    versionId: 'img-1',
    marker: '[cy-frame seq=1 seconds=1.250 version=img-1]',
  })
  const second = attachment({
    id: 'cap-2',
    sequence: 2,
    seconds: '0.5',
    savedSeconds: '0.500',
    versionId: 'img-2',
    marker: '[cy-frame seq=2 seconds=0.500 version=img-2]',
  })
  const original = draftOf([first, second])
  original.body = '__CY007_MARKER_0__ 开场  说明\n\n' + original.body
  const removedFirst = removeDraftAttachment(original, 'cap-1')
  assert.equal(removedFirst.attachments.length, 1)
  assert.equal(removedFirst.attachments[0]!.sequence, 1)
  assert.equal(removedFirst.attachments[0]!.marker, '[cy-frame seq=1 seconds=0.500 version=img-2]')
  assert.equal(removedFirst.body.includes('[cy-frame seq=1 seconds=0.500 version=img-2]'), true)
  assert.equal(removedFirst.body.includes('seconds=0.5 '), false)
  assert.ok(removedFirst.body.startsWith('__CY007_MARKER_0__ 开场  说明\n\n'))
  assert.equal(removedFirst.body.includes('img-1'), false)
  assert.equal(removedFirst.body.includes('seq=2'), false)

  const removedSecond = removeDraftAttachment(draftOf([first, second]), 'cap-2')
  assert.equal(removedSecond.attachments[0]!.marker, '[cy-frame seq=1 seconds=1.250 version=img-1]')
  assert.equal(removedSecond.body.includes('[cy-frame seq=1 seconds=1.250 version=img-1]'), true)
  assert.equal(removedSecond.body.includes('seconds=1.25 '), false)
  assert.equal(removedSecond.body.includes('img-2'), false)
})
