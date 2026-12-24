import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { resolvePreviewConfig } from '../src/asset-preview-config.ts'
import {
  cleanupEligibility,
  previewHolderId,
  previewIdempotencyKey,
  previewLeaseFor,
  previewScopeHash,
  PreviewCacheStore,
  type PreviewCacheEntry,
} from '../src/asset-preview-cache.ts'
import {
  parsePreviewEmptyBody,
  parsePreviewLeaseBody,
  parsePreviewMapBody,
} from '../src/asset-preview-policy.ts'
import type { ProbeResultV3 } from '../src/mp-003-contract.ts'

function probe(overrides: Partial<ProbeResultV3> = {}): ProbeResultV3 {
  return {
    assetVersionId: 'av_source',
    sourceObjectVersion: 'av_source',
    width: 1920,
    height: 1080,
    codedWidth: 1920,
    codedHeight: 1080,
    rotation: 0,
    firstPts: 0,
    durationPts: 30_000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 30_000,
    frameRateNumerator: 30,
    frameRateDenominator: 1,
    endConfirmed: true,
    hasAudio: true,
    videoCodec: 'h264',
    audioCodec: 'aac',
    formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
    ...overrides,
  }
}

test('缓存范围按用户隔离，摘要键区分尝试与配方', () => {
  const base = { workspaceId: 'ws_1', ownerNamespace: 'ns_1', userId: 'user_a' }
  const a = previewScopeHash(base)
  const b = previewScopeHash({ ...base, userId: 'user_b' })
  const ws = previewScopeHash({ ...base, workspaceId: 'ws_2' })
  const ns = previewScopeHash({ ...base, ownerNamespace: 'ns_2' })
  assert.match(a, /^[a-f0-9]{64}$/u)
  assert.equal(a, previewScopeHash({ ...base }))
  assert.equal(new Set([a, b, ws, ns]).size, 4)
  const sourceSha = 'a'.repeat(64)
  const holder = previewHolderId(a, sourceSha)
  assert.equal(holder, `pvc:${a.slice(0, 24)}:${sourceSha.slice(0, 24)}`)
  assert.match(holder, /^[A-Za-z0-9._:-]{1,128}$/u)
  const key1 = previewIdempotencyKey({ scopeHash: a, sourceSha256: sourceSha, recipeId: 'r', attempt: 1 })
  const key2 = previewIdempotencyKey({ scopeHash: a, sourceSha256: sourceSha, recipeId: 'r', attempt: 2 })
  const keyB = previewIdempotencyKey({ scopeHash: b, sourceSha256: sourceSha, recipeId: 'r', attempt: 1 })
  assert.match(key1, /^preview-[a-f0-9]{48}$/u)
  assert.notEqual(key1, key2)
  assert.notEqual(key1, keyB)
  const lease = previewLeaseFor(1_000_000, 60)
  assert.match(lease.id, /^pls_/u)
  assert.equal(lease.expiresAt, new Date(1_060_000).toISOString())
})

test('清理判定优先保护使用中租约，其次尊重缓存有效期', () => {
  const now = Date.parse('2026-01-01T00:00:00.000Z')
  const base: PreviewCacheEntry = {
    schemaVersion: 1,
    scopeHash: 'a'.repeat(64),
    sourceSha256: 'b'.repeat(64),
    recipeId: 'recipe',
    recipe: {
      id: 'recipe',
      width: 1280,
      height: 720,
      fps: 30,
      fit: 'contain',
      maxBytes: 1024,
    },
    sourceProbe: probe(),
    state: 'ready',
    attempt: 1,
    idempotencyKey: 'preview-key',
    holdHolderId: 'pvc:abc:def',
    createdAt: new Date(now - 1000).toISOString(),
    updatedAt: new Date(now - 1000).toISOString(),
    expiresAt: new Date(now - 500).toISOString(),
  }
  assert.deepEqual(cleanupEligibility(base, now), { cleanup: true })
  const active = {
    ...base,
    lease: { id: 'pls_1', expiresAt: new Date(now + 1000).toISOString() },
  }
  assert.deepEqual(cleanupEligibility(active, now), {
    cleanup: false,
    reason: 'in_use',
    leaseExpiresAt: new Date(now + 1000).toISOString(),
  })
  assert.deepEqual(cleanupEligibility(active, now + 1000), { cleanup: true })
  const fresh = {
    ...base,
    expiresAt: new Date(now + 5000).toISOString(),
    lease: { id: 'pls_2', expiresAt: new Date(now - 1).toISOString() },
  }
  assert.deepEqual(cleanupEligibility(fresh, now), {
    cleanup: false,
    reason: 'fresh',
    expiresAt: new Date(now + 5000).toISOString(),
  })
})

test('缓存存储按范围目录隔离、原子写入并忽略损坏索引', async () => {
  const root = await mkdtemp(join(tmpdir(), 'optisensus-preview-store-'))
  try {
    const store = new PreviewCacheStore(root)
    const scopeA = '1'.repeat(64)
    const scopeB = '2'.repeat(64)
    const source = '3'.repeat(64)
    const entry: PreviewCacheEntry = {
      schemaVersion: 1,
      scopeHash: scopeA,
      sourceSha256: source,
      recipeId: 'recipe',
      recipe: {
        id: 'recipe',
        width: 1280,
        height: 720,
        fps: 30,
        fit: 'contain',
        maxBytes: 1024,
      },
      sourceProbe: probe(),
      state: 'pending',
      attempt: 1,
      idempotencyKey: 'preview-key',
      holdHolderId: 'pvc:abc:def',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      expiresAt: new Date().toISOString(),
    }
    await store.write(entry)
    const file = join(root, scopeA, `${source}.json`)
    const info = await stat(file)
    assert.equal(info.mode & 0o777, 0o600)
    const dirInfo = await stat(join(root, scopeA))
    assert.equal(dirInfo.mode & 0o777, 0o700)
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), entry)
    assert.deepEqual(await store.read(scopeA, source), entry)
    assert.equal(await store.read(scopeB, source), undefined)
    await store.write({ ...entry, scopeHash: scopeB })
    assert.equal((await store.read(scopeB, source))?.scopeHash, scopeB)
    assert.equal((await store.read(scopeA, source))?.scopeHash, scopeA)
    await writeFile(file, '{broken')
    assert.equal(await store.read(scopeA, source), undefined)
    await writeFile(file, JSON.stringify({ ...entry, scopeHash: scopeB }))
    assert.equal(await store.read(scopeA, source), undefined)
    await writeFile(file, JSON.stringify({ ...entry, schemaVersion: 2 }))
    assert.equal(await store.read(scopeA, source), undefined)
    await store.write(entry)
    await store.remove(scopeA, source)
    assert.equal(await store.read(scopeA, source), undefined)
    assert.equal((await store.read(scopeB, source))?.scopeHash, scopeB)
    await mkdir(join(root, scopeB), { recursive: true })
    await assert.rejects(store.read('../escape', source), /预览缓存键无效/u)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('预览配置拒绝非法环境变量并使用安全默认值', () => {
  const defaults = resolvePreviewConfig({})
  assert.match(defaults.cacheDir, /optisensus-preview-cache$/u)
  assert.equal(defaults.waitMs, 5000)
  assert.equal(defaults.leaseTtlSeconds, 60)
  assert.equal(defaults.cacheTtlSeconds, 2_592_000)
  const custom = resolvePreviewConfig({
    OPTISENSUS_PREVIEW_CACHE_DIR: '/tmp/custom-preview',
    OPTISENSUS_PREVIEW_WAIT_MS: '0',
    OPTISENSUS_PREVIEW_LEASE_TTL_SECONDS: '1',
    OPTISENSUS_PREVIEW_CACHE_TTL_SECONDS: '0',
  })
  assert.equal(custom.cacheDir, '/tmp/custom-preview')
  assert.equal(custom.waitMs, 0)
  assert.equal(custom.leaseTtlSeconds, 1)
  assert.equal(custom.cacheTtlSeconds, 0)
  assert.throws(() => resolvePreviewConfig({ OPTISENSUS_PREVIEW_WAIT_MS: '-1' }), /配置错误/u)
  assert.throws(() => resolvePreviewConfig({ OPTISENSUS_PREVIEW_LEASE_TTL_SECONDS: '0' }), /配置错误/u)
  assert.throws(() => resolvePreviewConfig({ OPTISENSUS_PREVIEW_CACHE_TTL_SECONDS: 'abc' }), /配置错误/u)
})

test('预览请求体严格校验并识别身份字段篡改', () => {
  assert.deepEqual(parsePreviewMapBody({ seconds: '1.5' }), { ok: true, value: { seconds: '1.5' } })
  assert.deepEqual(parsePreviewMapBody({ seconds: 1.5 }), { ok: true, value: { seconds: 1.5 } })
  assert.equal(parsePreviewMapBody({}).ok, false)
  assert.equal(parsePreviewMapBody({ seconds: '1', extra: 1 }).ok, false)
  assert.equal(parsePreviewMapBody({ seconds: '1', userId: 'u' }).ok, false)
  const tampered = parsePreviewMapBody({ seconds: '1', userId: 'u' })
  assert.equal(tampered.ok === false && tampered.tampered, true)
  assert.equal(parsePreviewMapBody({ seconds: '' }).ok, false)
  assert.equal(parsePreviewMapBody({ seconds: '1\u0000' }).ok, false)
  assert.equal(parsePreviewMapBody({ seconds: Number.NaN }).ok, false)
  assert.equal(parsePreviewMapBody(null).ok, false)
  assert.deepEqual(parsePreviewEmptyBody(undefined), { ok: true, value: {} })
  assert.deepEqual(parsePreviewEmptyBody({}), { ok: true, value: {} })
  assert.equal(parsePreviewEmptyBody({ assetId: 'x' }).ok, false)
  assert.deepEqual(parsePreviewLeaseBody({}), { ok: true, value: {} })
  assert.deepEqual(parsePreviewLeaseBody({ leaseId: 'pls_1' }), {
    ok: true,
    value: { leaseId: 'pls_1' },
  })
  assert.equal(parsePreviewLeaseBody({ leaseId: 1 }).ok, false)
  assert.equal(parsePreviewLeaseBody({ leaseId: 'pls_1', role: 'owner' }).ok, false)
})
