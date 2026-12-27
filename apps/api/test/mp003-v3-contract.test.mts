import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  MP003_CONTRACT,
  MP003_V1_CONTRACT,
  MP003_V3_CONTRACT,
  MP003_V3_PATHS,
  MP003_V3_SDK_LOCK,
  validateJobRequestV3,
  validateMediaOutputForRequest,
  validateProbeRequestV3,
  validateRenewRequestV3,
} from '../src/mp-003-contract.ts'
import {
  audioM4a,
  concatCopy,
  concatTranscode,
  cropJob,
  lookupExample,
  mutable,
  probeExample,
  readJson,
  readText,
  renewExample,
  sha256,
  transcodeJob,
  v3Doc,
} from './support/mp003-v3-fixtures.mts'

test('v3 契约摘要、pin、SDK 锁定与示例请求校验', () => {
  assert.equal(sha256('contracts/mp-003-v3/openapi.json'), MP003_V3_CONTRACT.sha256)
  assert.equal(v3Doc.info.version, MP003_V3_CONTRACT.version)
  assert.deepEqual(readJson('contracts/mp-003-v3/pin.json'), {
    version: MP003_V3_CONTRACT.version,
    sha256: MP003_V3_CONTRACT.sha256,
  })
  assert.deepEqual(readJson('contracts/mp-003-v3/sdk-lock.json'), {
    name: MP003_V3_SDK_LOCK.name,
    version: MP003_V3_SDK_LOCK.version,
    contract: MP003_V3_CONTRACT,
    compatibleContracts: [MP003_CONTRACT, MP003_V1_CONTRACT],
  })
  assert.equal(MP003_V3_SDK_LOCK.version, '0.3.0')
  assert.equal(MP003_V3_PATHS.submit, '/v3/media/jobs')

  for (const job of [audioM4a, cropJob, transcodeJob, concatCopy, concatTranscode]) {
    assert.deepEqual(validateJobRequestV3(job), [])
  }
  assert.deepEqual(validateProbeRequestV3(probeExample), [])
  assert.deepEqual(validateRenewRequestV3(renewExample), [])
  assert.equal(lookupExample.contractVersion, '0.3.0')
  assert.equal(lookupExample.operation, 'media.concat')

  const wavWithBitrate = mutable(audioM4a)
  wavWithBitrate.output = { format: 'wav', sampleRate: 48_000, channels: 1, bitrateKbps: 96 }
  wavWithBitrate.transfer.writeGrant.contentType = 'audio/wav'
  assert.ok(validateJobRequestV3(wavWithBitrate).includes('wav_bitrate_not_allowed'))
  const oddWidth = mutable(transcodeJob)
  oddWidth.output.width = 1279
  assert.ok(validateJobRequestV3(oddWidth).includes('invalid_width'))
  const oddCrop = mutable(cropJob)
  oddCrop.output.region.width = 641
  assert.ok(validateJobRequestV3(oddCrop).includes('invalid_crop_region'))
  const singleSourceConcat = mutable(concatCopy)
  singleSourceConcat.transfer.readGrants = [singleSourceConcat.transfer.readGrants[0]!]
  assert.ok(validateJobRequestV3(singleSourceConcat).includes('invalid_read_grants'))
  const wrongContract = { ...mutable(transcodeJob), contractVersion: '0.2.0' }
  assert.ok(validateJobRequestV3(wrongContract).includes('unsupported_contract_version'))
  const wrongWrite = mutable(cropJob)
  wrongWrite.transfer.writeGrant.contentType = 'audio/mp4'
  assert.ok(validateJobRequestV3(wrongWrite).includes('output_format_write_grant_mismatch'))
  assert.ok(
    validateMediaOutputForRequest({ contentType: 'image/png', format: 'mp4' }, transcodeJob).length > 0,
  )
})

test('通用媒体校验与业务模块不按工作台名称分支', () => {
  const sources = [
    'apps/api/src/mp-003-contract.ts',
    'apps/api/src/mp-003-contract-common.ts',
    'apps/api/src/mp-003-contract-v3.ts',
    'apps/api/src/mp-003-contract-v31.ts',
    'apps/api/src/mp-003-validation.ts',
    'apps/api/src/mp-003-validation-common.ts',
    'apps/api/src/mp-003-validation-v3.ts',
    'apps/api/src/mp-003-validation-v31.ts',
    'apps/api/src/mp-003-client.ts',
    'apps/api/src/mp-003-client-support.ts',
    'apps/api/src/mp-003-client-types.ts',
    'apps/api/src/mp-003-preview.ts',
    'apps/api/src/mp-003-composition.ts',
  ]
  for (const source of sources) {
    assert.equal(/wb:(?:cy|ic|jm)/u.test(readText(source)), false, source)
  }
  for (const namespace of ['wb:cy', 'wb:ic', 'wb:jm', 'other:ns']) {
    const job = mutable(transcodeJob)
    job.context.namespace = namespace
    assert.deepEqual(validateJobRequestV3(job), [])
    const audio = mutable(audioM4a)
    audio.context.namespace = namespace
    assert.deepEqual(validateJobRequestV3(audio), [])
  }
})
