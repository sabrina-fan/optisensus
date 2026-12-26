import assert from 'node:assert/strict'
import { test } from 'node:test'
import { boundReferenceStudy, reopenedReferenceAnalysis } from '../lib/reference-proposal-model.ts'
import type { ReferenceAnalysis, ReferenceVideoAsset } from '../lib/reference-proposal-types.ts'

const assets: ReferenceVideoAsset[] = [
  {
    assetId: 'asset-a',
    versionId: 'version-a',
    name: '参考片 A',
    fileName: 'a.mp4',
    contentType: 'video/mp4',
  },
  {
    assetId: 'asset-b',
    versionId: 'version-b',
    name: '参考片 B',
    fileName: 'b.mp4',
    contentType: 'video/mp4',
  },
]

const pageDefaults = {
  selectedAssetKey: 'asset-a:version-a',
  startSeconds: '0.5',
  endSeconds: '2',
}

function analysis(id: string): Pick<ReferenceAnalysis, 'analysisId'> {
  return { analysisId: id }
}

test('无参考或来源明细不完整时保留当前表单', () => {
  assert.deepEqual(
    boundReferenceStudy({ kind: 'no-reference', detail: {} }, assets, pageDefaults),
    pageDefaults,
  )
  assert.deepEqual(
    boundReferenceStudy({ kind: 'reference', detail: { analysisId: 'ana-1' } }, assets, pageDefaults),
    pageDefaults,
  )
})

test('重开已绑定参考片时回填该版本和区间，不沿用第一条素材或默认区间', () => {
  const study = boundReferenceStudy(
    {
      kind: 'reference',
      detail: {
        analysisId: 'ana-b',
        source: { assetId: 'asset-b', versionId: 'version-b', fileName: 'b.mp4' },
        interval: { startSeconds: 1, endSeconds: 2.5 },
      },
    },
    assets,
    pageDefaults,
  )
  assert.deepEqual(study, {
    selectedAssetKey: 'asset-b:version-b',
    startSeconds: '1',
    endSeconds: '2.5',
  })
})

test('重开时绑定版本已不在可选列表，不改绑到其他当前版本', () => {
  const study = boundReferenceStudy(
    {
      kind: 'reference',
      detail: {
        analysisId: 'ana-old',
        source: { assetId: 'asset-b', versionId: 'version-retired' },
        interval: { startSeconds: 0, endSeconds: 1.2 },
      },
    },
    assets,
    pageDefaults,
  )
  assert.equal(study.selectedAssetKey, '')
  assert.equal(study.startSeconds, '0')
  assert.equal(study.endSeconds, '1.2')
  assert.notEqual(study.selectedAssetKey, pageDefaults.selectedAssetKey)
})

test('重开读当前分析失败时，不继续展示另一条来源的关键帧', () => {
  assert.equal(reopenedReferenceAnalysis(analysis('ana-b'), analysis('ana-a'), 'ana-b')?.analysisId, 'ana-b')
  assert.equal(reopenedReferenceAnalysis(null, analysis('ana-b'), 'ana-b')?.analysisId, 'ana-b')
  assert.equal(reopenedReferenceAnalysis(null, analysis('ana-a'), 'ana-b'), null)
  assert.equal(reopenedReferenceAnalysis(null, null, undefined), null)
})

test('返回的分析与当前绑定不符时，拒绝串片并保留同编号的已知分析', () => {
  const matching = analysis('ana-b')
  assert.equal(reopenedReferenceAnalysis(analysis('ana-a'), null, 'ana-b'), null)
  assert.equal(reopenedReferenceAnalysis(analysis('ana-a'), matching, 'ana-b'), matching)
  assert.equal(reopenedReferenceAnalysis(analysis('ana-a'), null, undefined), null)
})
