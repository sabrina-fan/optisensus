import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { encodeWavPcm16 } from '../src/sound/wav.ts'
import { BundleCyCc0CatalogRepository } from '../src/cy-cc0/repository.ts'
import { catalogFingerprint } from '../src/cy-cc0/fingerprint.ts'
import type { CyCc0CatalogEntry } from '../src/cy-cc0/types.ts'
import type { ImportsStore } from '../src/imports-store.ts'

const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')

test('目录仓库原子写入内容寻址对象与不可覆盖清单，同指纹不重复发布', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cy-cc0-repository-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { bytes, digest, entry, fingerprint } = sample()
  const { bundles, batches } = fakeBundles()
  const previousRoot = process.env.OPTISENSUS_BUNDLE_ROOT
  process.env.OPTISENSUS_BUNDLE_ROOT = root
  t.after(() => {
    if (previousRoot === undefined) delete process.env.OPTISENSUS_BUNDLE_ROOT
    else process.env.OPTISENSUS_BUNDLE_ROOT = previousRoot
  })
  const repository = new BundleCyCc0CatalogRepository(async () => ({ bundles }), root)
  const input = {
    mode: 'fixture' as const,
    fingerprint,
    syncedAt: '2026-12-30T00:00:00.000Z',
    rejectedCount: 0,
    entries: [entry],
    files: [{ sha256: digest, bytes }],
  }

  const first = await repository.replace(input)
  assert.deepEqual(first, { version: 1, fingerprint })
  assert.equal(batches.length, 1)
  assert.equal((batches[0]!.catalog as Record<string, unknown>).fingerprint, fingerprint)
  assert.deepEqual(readFileSync(join(root, 'objects', digest)), bytes)
  const manifestName = readdirSync(join(root, 'manifests'))[0]!
  const manifestBytes = readFileSync(join(root, 'manifests', manifestName))
  assert.equal(manifestName, sha256(manifestBytes) + '.json')
  assert.deepEqual(await repository.read(), {
    version: 1,
    mode: 'fixture',
    fingerprint,
    syncedAt: input.syncedAt,
    entries: [entry],
  })

  const repeated = await repository.replace(input)
  assert.deepEqual(repeated, { version: 1, fingerprint })
  assert.equal(batches.length, 1)

  const original = readFileSync(join(root, 'objects', digest))
  writeFileSync(join(root, 'objects', digest), Buffer.alloc(original.length))
  const changed = { ...entry, title: 'CX Mouse Click Changed', sha256: digest }
  const changedFingerprint = catalogFingerprint('fixture', [changed])
  await assert.rejects(
    repository.replace({
      ...input,
      fingerprint: changedFingerprint,
      entries: [changed],
    }),
    /内容寻址文件/u,
  )
  assert.deepEqual(readFileSync(join(root, 'objects', digest)), Buffer.alloc(original.length))
  assert.equal(batches.length, 1)
})

function sample() {
  const bytes = encodeWavPcm16(new Float32Array(480).fill(0.2), 48_000, 1)
  const digest = sha256(bytes)
  const entry: CyCc0CatalogEntry = {
    assetId: 'cycc0_' + sha256('asset').slice(0, 24),
    versionId: 'cycc0_' + sha256('version').slice(0, 24),
    pageUrl: 'https://opengameart.org/content/cy-mouse-click',
    downloadUrl: 'https://opengameart.org/sites/default/files/cy-mouse-click.wav',
    title: 'CX Mouse Click',
    author: 'QA Author',
    license: 'CC0-1.0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    reviewStatus: 'approved',
    format: 'wav',
    contentType: 'audio/wav',
    bytes: bytes.length,
    sha256: digest,
    durationSeconds: 0.01,
    terms: ['mouse'],
    kinds: ['tap'],
    usageScope: 'cy-action-effect',
    verifiedAt: '2026-12-30T00:00:00.000Z',
  }
  const fingerprint = catalogFingerprint('fixture', [entry])
  return { bytes, digest, entry, fingerprint }
}
function fakeBundles() {
  const batches: Record<string, unknown>[] = []
  const publish = async (review: { report: Record<string, unknown> }) => {
    batches.push({ ...review.report, status: 'active' })
    return false
  }
  const bundles = {
    async cyCc0Head() {
      const head = batches.at(-1)
      return head
        ? {
            id: String(head.release),
            version: Number(head.version),
            status: String(head.status),
            report: head,
          }
        : null
    },
    publish,
    async withdraw() {
      if (batches.at(-1)) batches.at(-1)!.status = 'withdrawn'
      return { release: batches.at(-1)!.release, status: 'withdrawn' }
    },
  } as unknown as ImportsStore['bundles']
  return { bundles, batches }
}
