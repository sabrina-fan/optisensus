import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  activeVideoVersionOf,
  clearDraftState,
  draftStorageKey,
  insertMarkerIntoBody,
  loadDraftState,
  removeMarkerAndRenumber,
  resolvePatchTemplateSelection,
  saveDraftState,
  summarizeDiffEntry,
} from '../lib/edit-revision-model.ts'

function memoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
  }
}

test('草稿移除附件时同步删标记并重排剩余序号，不留残留', () => {
  const m1 = '[cy-frame seq=1 seconds=0.042 version=vid-v1]'
  const m2 = '[cy-frame seq=2 seconds=1.250 version=vid-v2]'
  const body = insertMarkerIntoBody(insertMarkerIntoBody('请修正画面', m1), m2)
  assert.ok(body.includes(m1))
  assert.ok(body.includes(m2))
  const removed = removeMarkerAndRenumber(
    body,
    [
      { id: 'a1', marker: m1, seconds: '0.042', versionId: 'vid-v1', fileName: 'clip.mp4' },
      { id: 'a2', marker: m2, seconds: '1.250', versionId: 'vid-v2', fileName: 'clip2.mp4' },
    ],
    'a1',
  )
  assert.equal(removed.items.length, 1)
  assert.equal(removed.items[0]!.sequence, 1)
  assert.equal(removed.items[0]!.marker, '[cy-frame seq=1 seconds=1.250 version=vid-v2]')
  assert.equal(removed.body, '请修正画面 [cy-frame seq=1 seconds=1.250 version=vid-v2]')
  const item = { id: 'a1', marker: m1, seconds: '0.042', versionId: 'vid-v1', fileName: 'clip.mp4' }
  for (const [body, expected] of [
    ['开场  说明\n\n对比 ' + m1 + ' 和', '开场  说明\n\n对比 和'],
    ['甲' + m1 + ' 乙', '甲 乙'],
    ['甲 ' + m1 + '乙', '甲 乙'],
    ['甲 ' + m1 + '  乙', '甲  乙'],
    ['甲\n' + m1 + '\n乙', '甲\n\n乙'],
    ['甲 ' + m1 + ' ' + m1 + ' 乙', '甲 乙'],
  ] as const)
    assert.equal(removeMarkerAndRenumber(body, [item], 'a1').body, expected)
  assert.ok(!removed.body.includes('vid-v1'))
  assert.ok(!removed.body.includes('seq=2'))
  assert.ok(removed.body.includes('[cy-frame seq=1 seconds=1.250 version=vid-v2]'))
})

test('草稿按工作空间、项目与流程隔离保存并在重开后恢复', () => {
  const storage = memoryStorage()
  const keyA = draftStorageKey('ws-1', 'proj-1', 'eda-1')
  const keyB = draftStorageKey('ws-1', 'proj-1', 'eda-2')
  assert.notEqual(keyA, keyB)
  saveDraftState(storage, keyA, {
    body: '草稿批注 [cy-frame seq=1 seconds=0.042 version=vid-v1]',
    targetRevision: 1,
    targetFlowVersion: 2,
    attachments: [
      {
        id: 'att-1',
        kind: 'frame_job',
        frameJobId: 'tsk_1',
        sequence: 1,
        seconds: '0.04166',
        savedSeconds: '0.042',
        versionId: 'vid-v1',
        fileName: 'clip.mp4',
        marker: '[cy-frame seq=1 seconds=0.042 version=vid-v1]',
        label: '0.04s · clip.mp4',
        contentType: 'image/jpeg',
        byteSize: 1200,
        width: 1280,
        height: 720,
        sha256: 'a'.repeat(64),
        isHistorical: true,
      },
    ],
  })
  const loaded = loadDraftState(storage, keyA)
  assert.ok(loaded)
  assert.equal(loaded.targetRevision, 1)
  assert.equal(loaded.attachments.length, 1)
  assert.equal(loadDraftState(storage, keyB), null)
  clearDraftState(storage, keyA)
  assert.equal(loadDraftState(storage, keyA), null)
})

test('结构化补丁差异文本清晰展示前后值', () => {
  assert.equal(
    summarizeDiffEntry({ field: 'title', label: '标题', before: '旧标题', after: '新标题' }),
    '标题：旧标题 → 新标题',
  )
})

test('播放器活动版本与后端当前目标一致：成片优先、其次样片、最后输入素材', () => {
  const source = {
    currentRevision: {
      assetVersionId: 'asset-v1',
      renders: [] as { mode: 'preview' | 'final'; outputVersionId: string }[],
    },
  }
  assert.equal(activeVideoVersionOf(source), 'asset-v1')
  source.currentRevision.renders = [{ mode: 'preview', outputVersionId: 'preview-v1' }]
  assert.equal(activeVideoVersionOf(source), 'preview-v1')
  source.currentRevision.renders.push({ mode: 'final', outputVersionId: 'final-v1' })
  assert.equal(activeVideoVersionOf(source), 'final-v1')
})

test('补丁模板默认跟随当前修订的版本化模板，手动选择后使用所选版本', () => {
  const data = { currentRevision: { templateId: 'tpl-1', templateVersion: 2 } }
  assert.deepEqual(resolvePatchTemplateSelection(data, null), {
    templateId: 'tpl-1',
    templateVersion: 2,
  })
  assert.deepEqual(resolvePatchTemplateSelection(data, { templateId: 'tpl-2', templateVersion: 5 }), {
    templateId: 'tpl-2',
    templateVersion: 5,
  })
})
