import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { MP002_CONTRACT, MP002_PATHS } from '../src/mp-002-contract.ts'

const contractUrl = new URL('../contracts/mp-002/openapi.json', import.meta.url)
const pinUrl = new URL('../contracts/mp-002/pin.json', import.meta.url)

function contractPaths(): string[] {
  const raw = readFileSync(fileURLToPath(contractUrl))
  return Object.keys((JSON.parse(raw.toString('utf8')) as { paths: Record<string, unknown> }).paths).sort()
}

test('Optisensus 锁定的 MP-002 契约副本摘要、版本与客户端路由保持一致', () => {
  const raw = readFileSync(fileURLToPath(contractUrl))
  const digest = createHash('sha256').update(raw).digest('hex')
  const pin = JSON.parse(readFileSync(fileURLToPath(pinUrl), 'utf8')) as {
    version: string
    sha256: string
  }
  assert.equal(pin.version, MP002_CONTRACT.version)
  assert.equal(pin.sha256, MP002_CONTRACT.sha256)
  assert.equal(digest, MP002_CONTRACT.sha256)
  const contract = JSON.parse(raw.toString('utf8')) as {
    info: { version: string }
    paths: Record<string, unknown>
  }
  assert.equal(contract.info.version, MP002_CONTRACT.version)
  const expectedPaths = [
    '/v1/storage/uploads',
    '/v1/storage/uploads/{uploadId}',
    '/v1/storage/uploads/{uploadId}/grant',
    '/v1/storage/uploads/{uploadId}/complete',
    '/v1/storage/assets/{versionId}',
    '/v1/storage/assets/{versionId}/holds',
    '/v1/storage/assets/{versionId}/holds/{holderId}',
    '/v1/storage/assets/{versionId}/read-grants',
    '/v1/storage/write-grants',
    '/v1/storage/write-grants/{writeId}/complete',
    '/v1/cos/grants/{grantId}',
  ].sort()
  const paths = contractPaths()
  for (const path of expectedPaths) assert.ok(paths.includes(path), `契约缺少路径 ${path}`)
  assert.equal(MP002_PATHS.uploads, '/v1/storage/uploads')
  assert.equal(MP002_PATHS.upload('upl_1'), '/v1/storage/uploads/upl_1')
  assert.equal(MP002_PATHS.uploadGrant('upl_1'), '/v1/storage/uploads/upl_1/grant')
  assert.equal(MP002_PATHS.uploadComplete('upl_1'), '/v1/storage/uploads/upl_1/complete')
  assert.equal(MP002_PATHS.asset('av_1'), '/v1/storage/assets/av_1')
  assert.equal(MP002_PATHS.holds('av_1'), '/v1/storage/assets/av_1/holds')
  assert.equal(MP002_PATHS.hold('av_1', 'ref:r1'), '/v1/storage/assets/av_1/holds/ref%3Ar1')
  assert.equal(MP002_PATHS.readGrants('av_1'), '/v1/storage/assets/av_1/read-grants')
  assert.equal(MP002_PATHS.writeGrants, '/v1/storage/write-grants')
  assert.equal(MP002_PATHS.writeComplete('wr_1'), '/v1/storage/write-grants/wr_1/complete')
  assert.equal(MP002_PATHS.cosGrant('g_1'), '/v1/cos/grants/g_1')
  assert.ok(
    !readFileSync(fileURLToPath(new URL('../src/asset.service.ts', import.meta.url)), 'utf8').includes(
      '/v1/cos/',
    ),
  )
})
