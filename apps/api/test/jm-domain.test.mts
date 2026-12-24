import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  JM_DEFAULT_NAME,
  JM_MAX_BYTES,
  JM_MAX_NAME_LENGTH,
  canonicalMediaName,
  hasControlCharacter,
  isJmPurpose,
  normalizedContentType,
  parseCreateLibraryBody,
  parseCreateUploadBody,
  parseDeleteLibraryBody,
  parseEmptyBody,
  parseRenameLibraryBody,
  parseSetDefaultBody,
  storedAuthorization,
  validContentType,
} from '../src/jm/policy.ts'

function authorization(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    allowedProjects: 'all',
    externalTransmission: true,
    validUntil: '2099-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function libraryBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { purpose: 'narration', authorization: authorization(), ...overrides }
}

function assertParseFailure(
  parsed: { ok: boolean; tampered?: boolean; code?: string; message?: string },
  expected: { tampered?: boolean; code?: string } = {},
): void {
  assert.equal(parsed.ok, false)
  assert.equal(parsed.tampered, expected.tampered ?? false)
  if (expected.code !== undefined) assert.equal(parsed.code, expected.code)
}

test('素材库命名缺省、裁剪截断与显式拒绝', () => {
  const defaulted = parseCreateLibraryBody(libraryBody())
  assert.equal(defaulted.ok, true)
  if (!defaulted.ok) return
  assert.equal(defaulted.value.name, JM_DEFAULT_NAME)
  assert.equal(defaulted.value.purpose, 'narration')
  assert.equal(defaulted.value.authorization.validUntil, '2099-01-01T00:00:00.000Z')

  const blank = parseCreateLibraryBody(libraryBody({ name: '   ' }))
  assert.equal(blank.ok && blank.value.name, JM_DEFAULT_NAME)
  const padded = parseCreateLibraryBody(libraryBody({ name: '  人物参考库  ' }))
  assert.equal(padded.ok && padded.value.name, '人物参考库')
  const long = parseCreateLibraryBody(libraryBody({ name: '长'.repeat(120) }))
  assert.equal(long.ok && long.value.name.length, JM_MAX_NAME_LENGTH)
  assertParseFailure(parseCreateLibraryBody(libraryBody({ name: '带\u0007控制符' })))
  assertParseFailure(parseCreateLibraryBody(libraryBody({ name: 12 })))
  assertParseFailure(parseCreateLibraryBody(libraryBody({ prompt: '越界字段' })))
  assertParseFailure(parseCreateLibraryBody(libraryBody({ workspaceId: 'ws-forged' })), {
    tampered: true,
  })

  const rename = parseRenameLibraryBody({ name: '  新名字  ' })
  assert.equal(rename.ok && rename.value, '新名字')
  assert.equal(parseRenameLibraryBody({ name: 'x'.repeat(100) }).ok, true)
  assertParseFailure(parseRenameLibraryBody({ name: '   ' }), { code: 'JM_NAME_REQUIRED' })
  assertParseFailure(parseRenameLibraryBody({}))
  assertParseFailure(parseRenameLibraryBody({ name: 'a\u0000b' }))
  assertParseFailure(parseRenameLibraryBody({ name: '合法', ownerNamespace: 'ns-x' }), {
    tampered: true,
  })
})

test('用途与授权范围解析校验', () => {
  assert.equal(isJmPurpose('narration') && isJmPurpose('tour'), true)
  assert.equal(isJmPurpose('other'), false)
  const allowed = parseCreateLibraryBody(
    libraryBody({
      purpose: 'tour',
      authorization: authorization({ allowedProjects: ['prj_a', 'prj_b', 'prj_a'] }),
    }),
  )
  assert.equal(allowed.ok, true)
  if (!allowed.ok) return
  assert.deepEqual(allowed.value.authorization.allowedProjects, ['prj_a', 'prj_b'])
  assert.equal(allowed.value.purpose, 'tour')

  const offset = parseCreateLibraryBody(
    libraryBody({ authorization: authorization({ validUntil: '2030-05-06T07:08:09+08:00' }) }),
  )
  assert.equal(offset.ok && offset.value.authorization.validUntil, '2030-05-05T23:08:09.000Z')
  const open = parseCreateLibraryBody(libraryBody({ authorization: authorization({ validUntil: null }) }))
  assert.equal(open.ok && open.value.authorization.validUntil, null)

  const invalidAuth = [
    { allowedProjects: 'all', externalTransmission: true, validUntil: 123 },
    { allowedProjects: [], externalTransmission: true, validUntil: null },
    { allowedProjects: ['a/b'], externalTransmission: true, validUntil: null },
    { allowedProjects: 'all', externalTransmission: 'yes', validUntil: null },
    { allowedProjects: 'all', externalTransmission: true, validUntil: '2030-01-01T00:00:00' },
    { allowedProjects: 'all', externalTransmission: true, validUntil: 'not-a-date' },
    { allowedProjects: 'all', externalTransmission: true, validUntil: null, extra: 1 },
  ]
  for (const entry of invalidAuth) {
    assertParseFailure(parseCreateLibraryBody(libraryBody({ authorization: entry })))
  }
  const noExpiry = parseCreateLibraryBody(
    libraryBody({ authorization: { allowedProjects: 'all', externalTransmission: true } }),
  )
  assert.equal(noExpiry.ok && noExpiry.value.authorization.validUntil, null)
  assertParseFailure(parseCreateLibraryBody({ purpose: 'narration' }))
  assertParseFailure(parseCreateLibraryBody({ purpose: 'unknown', authorization: authorization() }))
  assertParseFailure(parseCreateLibraryBody(null))
  assert.throws(() => storedAuthorization({ allowedProjects: [] }), /授权记录损坏/)
})

test('默认素材与回收站请求体边界', () => {
  assert.deepEqual(parseSetDefaultBody({ libraryId: 'lib-1' }), { ok: true, value: 'lib-1' })
  assert.deepEqual(parseSetDefaultBody({ libraryId: null }), { ok: true, value: null })
  assert.deepEqual(parseSetDefaultBody({ libraryId: '' }), { ok: true, value: null })
  assertParseFailure(parseSetDefaultBody({}))
  assertParseFailure(parseSetDefaultBody({ libraryId: 'bad/id' }))
  assertParseFailure(parseSetDefaultBody({ libraryId: null, userId: 'u' }), { tampered: true })

  assertParseFailure(parseDeleteLibraryBody(undefined), { code: 'JM_DELETE_CONFIRM_REQUIRED' })
  assertParseFailure(parseDeleteLibraryBody({}), { code: 'JM_DELETE_CONFIRM_REQUIRED' })
  assertParseFailure(parseDeleteLibraryBody({ confirmed: false }), {
    code: 'JM_DELETE_CONFIRM_REQUIRED',
  })
  assert.equal(parseDeleteLibraryBody({ confirmed: true }).ok, true)
  assertParseFailure(parseDeleteLibraryBody({ confirmed: true, workspaceId: 'ws' }), {
    tampered: true,
  })
  assert.equal(parseEmptyBody(undefined).ok, true)
  assert.equal(parseEmptyBody({}).ok, true)
  assertParseFailure(parseEmptyBody({ force: true }))
  assertParseFailure(parseEmptyBody([]))
})

test('素材上传命名、格式与内容类型校验', () => {
  const person = parseCreateUploadBody({
    role: 'person',
    fileName: 'My Clip.MOV',
    contentType: 'Video/QuickTime',
    byteSize: 1024,
  })
  assert.equal(person.ok, true)
  if (!person.ok) return
  assert.equal(person.value.fileName, '人物参考.mov')
  assert.equal(person.value.contentType, 'video/quicktime')
  assert.equal(person.value.extension, 'mov')

  const voice = parseCreateUploadBody({
    role: 'voice',
    fileName: 'sample.flac',
    contentType: 'audio/flac',
    byteSize: 1,
  })
  assert.equal(voice.ok && voice.value.fileName, '音色参考.flac')
  assert.equal(canonicalMediaName('person', 'webm'), '人物参考.webm')
  assert.equal(normalizedContentType(' Audio/MPEG '), 'audio/mpeg')

  assertParseFailure(
    parseCreateUploadBody({ role: 'avatar', fileName: 'a.mp4', contentType: 'video/mp4', byteSize: 1 }),
    { code: 'JM_UPLOAD_ROLE_INVALID' },
  )
  for (const fileName of ['voice.mp3', 'voice', '.mp4']) {
    assertParseFailure(
      parseCreateUploadBody({ role: 'person', fileName, contentType: 'video/mp4', byteSize: 1 }),
      { code: 'JM_UPLOAD_FORMAT_UNSUPPORTED' },
    )
  }
  for (const fileName of ['../clip.mp4', 'a/b.mp4', 'a\u0001.mp4']) {
    assertParseFailure(
      parseCreateUploadBody({ role: 'person', fileName, contentType: 'video/mp4', byteSize: 1 }),
    )
  }
  assertParseFailure(
    parseCreateUploadBody({ role: 'voice', fileName: 'voice.txt', contentType: 'audio/mpeg', byteSize: 1 }),
    { code: 'JM_UPLOAD_FORMAT_UNSUPPORTED' },
  )
  assertParseFailure(
    parseCreateUploadBody({ role: 'person', fileName: 'a.mp4', contentType: 'video', byteSize: 1 }),
  )
})

test('素材上传大小与身份字段校验', () => {
  for (const byteSize of [0, -4, 1.5, Number.NaN]) {
    assertParseFailure(
      parseCreateUploadBody({ role: 'person', fileName: 'a.mp4', contentType: 'video/mp4', byteSize }),
    )
  }
  assertParseFailure(
    parseCreateUploadBody({
      role: 'person',
      fileName: 'a.mp4',
      contentType: 'video/mp4',
      byteSize: JM_MAX_BYTES + 1,
    }),
    { code: 'JM_UPLOAD_TOO_LARGE' },
  )
  assertParseFailure(
    parseCreateUploadBody({
      role: 'person',
      fileName: 'a.mp4',
      contentType: 'video/mp4',
      byteSize: 1,
      workspaceId: 'ws',
    }),
    { tampered: true },
  )
  assertParseFailure(
    parseCreateUploadBody({
      role: 'person',
      fileName: 'a.mp4',
      contentType: 'video/mp4',
      byteSize: 1,
      libraryId: 'lib',
    }),
  )
  assert.equal(validContentType('video/mp4'), true)
  assert.equal(validContentType('video/mp4; charset=utf-8'), false)
  assert.equal(hasControlCharacter('normal'), false)
})
