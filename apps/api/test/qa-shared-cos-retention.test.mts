import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { cosDisposition, cosTestPrefix, retainedCosManifest } from './support/qa-shared-cos-retention.mts'

const runId = 'qaload-261227-7baf8a60'
const folder = 'recordings/optisensus/qa-shared/qaload-261227-7baf8a60/'
const clientId = 'synthetic-client'
const tenantId = 'qa-tenant'
const namespace = 'qa-ic-1'
const identity = { clientId, tenantId, environment: 'test' }
const bucket = 'synthetic-123456'
const region = 'ap-shanghai'
const fileName = 'qa-shared-7baf8a60-ic-v1.png'
const options = { runId, bucket, region, ...identity, namespaces: [namespace], fileNames: [fileName] }
const digest = 'a'.repeat(64)
const uuid = '2844f23b-952d-4e36-9716-1bd8cf94342c'
function hash(values: string[]) {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 32)
}
const destination = hash([bucket, region, folder.slice(0, -1)])
const scope = hash([clientId, 'test', tenantId, namespace])
const key = ['cos', destination, scope, uuid, digest].join('/')
const row = {
  id: 'v',
  client_id: clientId,
  environment: 'test',
  tenant_id: tenantId,
  owner_namespace: namespace,
  file_name: fileName,
  object_key: key,
  status: 'ready',
  sha256: digest,
}
const upload = {
  ...row,
  id: 'u',
  promoted_object_key: key,
  promoted_sha256: digest,
  parts: '[]',
  status: 'promoted_pending_registration',
}

test('真实 COS 默认留存，只有显式选择 delete 才准执行严格删除', () => {
  assert.equal(cosDisposition(undefined), 'retain')
  assert.equal(cosDisposition('retain'), 'retain')
  assert.equal(cosDisposition('delete'), 'delete')
  for (const mode of ['', 'true', 'delete ', 'all']) assert.throws(() => cosDisposition(mode))
  assert.equal(cosTestPrefix(runId), folder)
  for (const invalid of ['abc', '../catcut', runId + '/sub', runId + '\n']) {
    assert.throws(() => cosTestPrefix(invalid))
  }
})

test('按本次实际键去重，登记中途失败的提升对象，不把本地分片视作远端残留', () => {
  const pending = {
    ...upload,
    promoted_object_key: null,
    promoted_sha256: null,
    parts: '[{"objectKey":"parts/local"}]',
  }
  const result = retainedCosManifest(options, { versions: [row], uploads: [upload, pending] })
  assert.deepEqual(result, { runId, prefix: folder, mode: 'retain', versions: 1, objectKeys: [folder + key] })
  assert.deepEqual(retainedCosManifest(options, { versions: [], uploads: [upload] }).objectKeys, [
    folder + key,
  ])
  assert.deepEqual(retainedCosManifest(options, { versions: [], uploads: [pending] }).objectKeys, [])
  assert.ok(!JSON.stringify(result).includes(bucket))
})

test('其他批次、存储位置、作用域、原始文件名和摘要均不得记入留存清单', () => {
  for (const invalid of [
    { runId: 'qaload-261227-00112233' },
    { bucket: 'other-123456' },
    { region: 'other' },
    { tenantId: 'other' },
    { environment: 'other' },
    { clientId: 'other' },
    { namespaces: ['other'] },
    { fileNames: ['other'] },
  ]) {
    assert.throws(() => retainedCosManifest({ ...options, ...invalid }, { versions: [row], uploads: [] }))
  }
  const badKeys = [key + '?sig=secret', key + '/..', 'parts/' + scope, key.replace(scope, destination)]
  for (const bad of badKeys) {
    const record = () =>
      retainedCosManifest(options, { versions: [], uploads: [{ ...upload, promoted_object_key: bad }] })
    assert.throws(record, (error: Error) => !error.message.includes(bad))
  }
  assert.throws(() =>
    retainedCosManifest(options, { versions: [{ ...row, sha256: 'b'.repeat(64) }], uploads: [] }),
  )
})
