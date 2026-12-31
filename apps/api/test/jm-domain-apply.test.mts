import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  JmError,
  JmStoreConflictError,
  jmFailureStatus,
  storeConflictAsJmError,
  type JmStoreConflictReason,
} from '../src/jm/errors.ts'
import {
  assertTransferAllowed,
  evaluateAuthorization,
  isMediaRole,
  isSha256Hex,
  parseApplyLibraryBody,
  parseCreateTaskBody,
  parseJm,
  parseReadGrantBody,
  parseUploadCompleteBody,
} from '../src/jm/policy.ts'
import { isTaskLocked, storedSegments } from '../src/jm/segments.ts'
import { libraryMediaHolderId, taskMediaHolderId } from '../src/jm/types.ts'
import type { JmLibraryAssetRecord, JmLibraryRecord } from '../src/jm/types.ts'
import { libraryView } from '../src/jm/views.ts'

const future = '2099-01-01T00:00:00.000Z'
const past = '2020-01-01T00:00:00.000Z'

function assertParseFailure(
  parsed: { ok: boolean; tampered?: boolean; code?: string; message?: string },
  expected: { tampered?: boolean; code?: string } = {},
): void {
  assert.equal(parsed.ok, false)
  assert.equal(parsed.tampered, expected.tampered ?? false)
  if (expected.code !== undefined) assert.equal(parsed.code, expected.code)
}

function parsedInput(): Record<string, unknown> {
  return { name: '任务', kind: 'narration', script: '文案', speed: 4.2, budget: 300 }
}

function asset(
  role: JmLibraryAssetRecord['role'],
  overrides: Partial<JmLibraryAssetRecord> = {},
): JmLibraryAssetRecord {
  const stamp = '2026-01-01T00:00:00.000Z'
  return {
    id: `asset-${role}`,
    libraryId: 'lib-1',
    workspaceId: 'ws-1',
    ownerNamespace: 'ns-1',
    workbench: 'jm',
    role,
    fileName: role === 'person' ? '人物参考.mp4' : '音色参考.mp3',
    contentType: role === 'person' ? 'video/mp4' : 'audio/mpeg',
    byteSize: 24,
    sha256: 'a'.repeat(64),
    platformVersionId: `ver-${role}`,
    platformUploadId: null,
    createdAt: stamp,
    updatedAt: stamp,
    ...overrides,
  }
}

function libraryRecord(overrides: Partial<JmLibraryRecord> = {}): JmLibraryRecord {
  return {
    id: 'lib-1',
    workspaceId: 'ws-1',
    ownerNamespace: 'ns-1',
    workbench: 'jm',
    name: '合成素材',
    purpose: 'narration',
    authorization: {
      allowedProjects: 'all',
      externalTransmission: true,
      validUntil: future,
    },
    paceProfile: null,
    assetRevision: 2,
    status: 'active',
    createdByUserId: 'user-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    deletedByUserId: null,
    ...overrides,
  }
}

test('上传完成摘要与读授权用途解析', () => {
  const digest = 'a'.repeat(64)
  assert.deepEqual(parseUploadCompleteBody({ sha256: digest }), { ok: true, value: digest })
  assertParseFailure(parseUploadCompleteBody({ sha256: 'A'.repeat(64) }))
  assertParseFailure(parseUploadCompleteBody({ sha256: 'a'.repeat(63) }))
  assertParseFailure(parseUploadCompleteBody({ sha256: digest, byteSize: 1 }))
  assertParseFailure(parseUploadCompleteBody({ sha256: digest, workspaceId: 'ws' }), {
    tampered: true,
  })
  assert.equal(isSha256Hex(digest), true)

  assert.deepEqual(parseReadGrantBody(undefined), { ok: true, value: 'preview' })
  assert.deepEqual(parseReadGrantBody({}), { ok: true, value: 'preview' })
  assert.deepEqual(parseReadGrantBody({ purpose: 'preview' }), { ok: true, value: 'preview' })
  assert.deepEqual(parseReadGrantBody({ purpose: 'transfer' }), { ok: true, value: 'transfer' })
  assertParseFailure(parseReadGrantBody({ purpose: 'download' }))
  assertParseFailure(parseReadGrantBody({ purpose: 'transfer', userId: 'u' }), { tampered: true })
})

test('任务草稿保留语速、预算、文案和分段，缺省分段为空', () => {
  const parsed = parseCreateTaskBody({
    name: '  口播任务  ',
    kind: 'narration',
    script: '合成文案',
    speed: 4.2,
    budget: 300,
    segments: [
      { index: 0, text: '第一段', file: null },
      { index: 1, nested: { ok: true } },
    ],
  })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.value.name, '口播任务')
  assert.equal(parsed.value.spent, 0)
  assert.equal(parsed.value.speed, 4.2)
  assert.equal(parsed.value.budget, 300)
  assert.equal(parsed.value.segments.length, 2)
  const omitted = parseCreateTaskBody({ ...parsedInput(), segments: undefined })
  assert.equal(omitted.ok && omitted.value.segments.length, 0)
  assert.equal(omitted.ok && omitted.value.spent, 0)
})

test('任务锁定状态、分段深拷贝与非法请求拒绝', () => {
  assert.equal(isTaskLocked({ spent: 1, segments: [] }), true)
  assert.equal(isTaskLocked({ spent: 0, segments: [{ file: 'seg-1.mp4' }] }), true)
  assert.equal(isTaskLocked({ spent: 0, segments: [{ file: null }, { file: false }, { file: '' }] }), false)
  assert.equal(isTaskLocked({ spent: 0, segments: [{ text: '无文件' }] }), false)

  const base = parsedInput()
  const invalidBodies: unknown[] = [
    { ...base, name: '   ' },
    { ...base, name: '坏\n名字' },
    { ...base, kind: 'unknown' },
    { ...base, script: 12 },
    { ...base, script: 'x'.repeat(200_001) },
    { ...base, speed: 0 },
    { ...base, speed: -1 },
    { ...base, speed: Number.NaN },
    { ...base, budget: -1 },
    { ...base, spent: -0.5 },
    { ...base, segments: 'not-array' },
    { ...base, segments: Array.from({ length: 2001 }, () => ({})) },
    { ...base, segments: [null] },
    { ...base, workspaceId: 'ws-forged' },
  ]
  for (const body of invalidBodies) assert.equal(parseCreateTaskBody(body).ok, false)
  const deep: Record<string, unknown> = { leaf: true }
  let cursor = deep
  for (let index = 0; index < 25; index += 1) {
    cursor = { next: cursor }
  }
  assertParseFailure(parseCreateTaskBody({ ...base, segments: [cursor] }))
  assert.equal(parseApplyLibraryBody({ libraryId: 'jml_1' }).ok, true)
  assertParseFailure(parseApplyLibraryBody({ libraryId: 'bad/id' }))
  assertParseFailure(parseApplyLibraryBody({ libraryId: 'jml_1', taskId: 't' }))
  assertParseFailure(parseApplyLibraryBody({ libraryId: 'jml_1', workspaceId: 'ws' }), {
    tampered: true,
  })
  assert.deepEqual(storedSegments([{ text: '段' }]), [{ text: '段' }])
  assert.throws(() => storedSegments({}), /分段记录损坏/)
})

test('授权规则校验用途、到期、外发与项目范围', () => {
  const valid = { allowedProjects: 'all' as const, externalTransmission: true, validUntil: future }
  const now = Date.parse('2026-12-24T00:00:00.000Z')
  assert.doesNotThrow(() =>
    evaluateAuthorization(
      { purpose: 'narration', authorization: valid },
      { kind: 'narration', projectId: 'prj_1', nowMs: now },
    ),
  )
  assert.throws(
    () =>
      evaluateAuthorization(
        { purpose: 'tour', authorization: valid },
        { kind: 'narration', projectId: 'prj_1', nowMs: now },
      ),
    (error: unknown) => error instanceof JmError && error.code === 'JM_PURPOSE_MISMATCH',
  )
  assert.throws(
    () =>
      evaluateAuthorization(
        { purpose: 'narration', authorization: { ...valid, validUntil: past } },
        { kind: 'narration', projectId: 'prj_1', nowMs: now },
      ),
    (error: unknown) => error instanceof JmError && error.code === 'JM_AUTHORIZATION_EXPIRED',
  )
  assert.throws(
    () =>
      evaluateAuthorization(
        { purpose: 'narration', authorization: { ...valid, externalTransmission: false } },
        { kind: 'narration', projectId: 'prj_1', nowMs: now },
      ),
    (error: unknown) => error instanceof JmError && error.code === 'JM_AUTHORIZATION_DENIED',
  )
  assert.throws(
    () =>
      evaluateAuthorization(
        { purpose: 'narration', authorization: { ...valid, allowedProjects: ['prj_2'] } },
        { kind: 'narration', projectId: 'prj_1', nowMs: now },
      ),
    (error: unknown) => error instanceof JmError && error.code === 'JM_AUTHORIZATION_DENIED',
  )
  assert.doesNotThrow(() =>
    evaluateAuthorization(
      { purpose: 'narration', authorization: { ...valid, allowedProjects: ['prj_1'] } },
      { kind: 'narration', projectId: 'prj_1', nowMs: now },
    ),
  )
  assert.doesNotThrow(() => assertTransferAllowed({ ...valid, validUntil: null }, now))
  assert.throws(() => assertTransferAllowed({ ...valid, validUntil: '2026-12-24T00:00:00.000Z' }, now))
  assert.equal(isMediaRole('person') && isMediaRole('voice'), true)
  assert.equal(isMediaRole('avatar'), false)
})

test('错误码映射、解析抛错与视图状态一致', () => {
  assert.equal(jmFailureStatus('JM_LIBRARY_NOT_FOUND'), 404)
  assert.equal(jmFailureStatus('JM_UPLOAD_TOO_LARGE'), 413)
  assert.equal(jmFailureStatus('JM_TASK_LOCKED'), 409)
  assert.throws(
    () => parseJm({ ok: false, tampered: true }),
    (error: unknown) =>
      error instanceof JmError && error.code === 'INVALID_JM_INPUT' && error.reason === 'identity_tampering',
  )
  assert.throws(
    () => parseJm({ ok: false, tampered: false, code: 'JM_NAME_REQUIRED', message: '请输入素材名称' }),
    (error: unknown) =>
      error instanceof JmError && error.code === 'JM_NAME_REQUIRED' && error.reason === 'invalid_jm_input',
  )
  const mapped: JmStoreConflictReason[] = [
    'library_not_found',
    'library_deleted',
    'library_not_active',
    'library_restore_conflict',
    'upload_not_found',
    'upload_not_pending',
    'task_not_found',
    'task_conflict',
    'state_conflict',
  ]
  for (const reason of mapped) {
    const error = storeConflictAsJmError(new JmStoreConflictError(reason))
    assert.ok(error instanceof JmError)
    assert.equal(jmFailureStatus(error.code) >= 400, true)
  }
  assert.equal(libraryMediaHolderId('lib', 'person'), 'jm-library:lib:person')
  assert.equal(taskMediaHolderId('task', 'voice'), 'jm-task:task:voice')

  const empty = libraryView(libraryRecord(), [asset('person')])
  assert.equal(empty.ready, false)
  assert.equal(empty.media.voice, null)
  assert.equal(empty.media.person?.fileName, '人物参考.mp4')
  const ready = libraryView(libraryRecord({ assetRevision: 3 }), [asset('person'), asset('voice')])
  assert.equal(ready.ready, true)
  assert.equal(ready.assetRevision, 3)
  assert.equal(ready.media.voice?.role, 'voice')
  assert.ok(!('workspaceId' in ready))
  assert.ok(!('platformVersionId' in ready.media.person!))
})
