import assert from 'node:assert/strict'
import { test } from 'node:test'
import { previewScopeHash } from '../src/asset-preview-cache.ts'
import { wardrobeCacheKey } from '../src/jm/reference-policy-base.ts'
import { isTailCacheValid, tailFrameView } from '../src/jm/tail-frame.ts'
import type { JmFirstSegmentSource, JmTailFrameState } from '../src/jm/types.ts'

test('预览缓存范围纳入工作台与项目，任一变化产生不同范围哈希', () => {
  const base = { workspaceId: 'ws_1', ownerNamespace: 'ns_1', userId: 'user_a' }
  const scoped = { ...base, workbench: 'ic', projectId: 'prj_1' }
  const digest = previewScopeHash(scoped)
  assert.match(digest, /^[a-f0-9]{64}$/u)
  assert.notEqual(digest, previewScopeHash(base))
  assert.notEqual(digest, previewScopeHash({ ...scoped, workbench: 'cy' }))
  assert.notEqual(digest, previewScopeHash({ ...scoped, projectId: 'prj_2' }))
  assert.equal(digest, previewScopeHash({ ...scoped }))
})

test('服装提取缓存键纳入工作台与策略指纹并保持版本前缀', () => {
  const scope = { workspaceId: 'ws_1', ownerNamespace: 'ns_1', projectId: 'prj_1' }
  const base = {
    userId: 'user_a',
    scope: { ...scope, workbench: 'jm' },
    sourceSha256: 'a'.repeat(64),
    cropVersion: 'crop-0123456789abcdef',
    policyFingerprint: 'f'.repeat(64),
  }
  const key = wardrobeCacheKey(base)
  assert.match(key, /^wardrobe-v1-[0-9a-f]{64}$/u)
  assert.equal(key, wardrobeCacheKey({ ...base }))
  assert.notEqual(key, wardrobeCacheKey({ ...base, policyFingerprint: 'e'.repeat(64) }))
  assert.notEqual(key, wardrobeCacheKey({ ...base, scope: { ...base.scope, workbench: 'ic' } }))
  assert.notEqual(key, wardrobeCacheKey({ ...base, scope }))
})

function tailFixture(
  policyFingerprint?: string,
  policyVersion?: number,
): {
  source: JmFirstSegmentSource
  state: JmTailFrameState
} {
  const source: JmFirstSegmentSource = {
    platformVersionId: 'av-first-1',
    holderId: 'jm-task:jmt_1:first',
    fileName: 'first.mp4',
    contentType: 'video/mp4',
    byteSize: 1024,
    sha256: 'a'.repeat(64),
    width: 720,
    height: 1280,
    boundAt: '2026-12-25T00:00:00.000Z',
  }
  const cache = {
    platformVersionId: 'av-tail-1',
    holderId: 'jm-task:jmt_1:tail-frame',
    sourceVersionId: 'av-first-1',
    sourceSha256: 'a'.repeat(64),
    imageSha256: 'b'.repeat(64),
    byteSize: 4096,
    contentType: 'image/png',
    width: 720,
    height: 1280,
    extractedAt: '2026-12-25T00:00:01.000Z',
    executionId: 'exec-1',
    actualPts: 149,
    actualTimeBaseNumerator: 1,
    actualTimeBaseDenominator: 25,
    ...(policyFingerprint === undefined ? {} : { policyFingerprint }),
    ...(policyVersion === undefined ? {} : { policyVersion }),
  }
  const state = {
    source,
    cache,
    invalidatedAt: null,
    invalidationReason: null,
    history: [],
  } as unknown as JmTailFrameState
  return { source, state }
}

test('尾帧缓存要求策略指纹一致，旧缓存缺少指纹时按失效处理', () => {
  const valid = tailFixture('f'.repeat(64), 1)
  const legacy = tailFixture()
  const oldPolicy = tailFixture('f'.repeat(64), 0)
  assert.equal(tailFrameView(valid.state).cache_ready, true)
  assert.equal(tailFrameView(legacy.state).cache_ready, false)
  assert.equal(tailFrameView(oldPolicy.state).cache_ready, false)
  assert.equal(isTailCacheValid(valid.state, valid.source, 'f'.repeat(64)), true)
  assert.equal(isTailCacheValid(valid.state, valid.source), true)
  assert.equal(isTailCacheValid(valid.state, valid.source, 'e'.repeat(64)), false)
  assert.equal(isTailCacheValid(legacy.state, valid.source, 'f'.repeat(64)), false)
  assert.equal(isTailCacheValid(legacy.state, valid.source), false)
  assert.equal(isTailCacheValid(oldPolicy.state, valid.source), false)
})
