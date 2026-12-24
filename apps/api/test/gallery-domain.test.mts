import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  authorizationActive,
  entryReferenceAllowed,
  entryStyleBindable,
  snapshotFromEntry,
} from '../src/gallery/domain.ts'
import { entryMediaSvg } from '../src/gallery/media.ts'
import { parseAuthorization, parseStyleTemplateSnapshotValue } from '../src/gallery/policy-common.ts'
import { parseCreateEntryBody } from '../src/gallery/policy-entry.ts'
import { parseCreateTaskBody } from '../src/gallery/policy-task.ts'
import { parseCreateTemplateBody } from '../src/gallery/policy-template.ts'
import { frozenFromVersion, parseStyleTemplateFrozen } from '../src/gallery/presentations.ts'
import type { GalleryAuthorization, GalleryEntryRecord } from '../src/gallery/types.ts'
import { parseTemplateSnapshot } from '../src/templates/snapshot.ts'

const NOW = new Date('2026-12-24T08:00:00.000Z')

function entryOf(overrides: Partial<GalleryEntryRecord> = {}): GalleryEntryRecord {
  return {
    id: 'gen_1',
    workspaceId: 'workspace-test',
    ownerNamespace: 'ns_test',
    workbench: 'cy',
    entryKey: 'OPUS-001',
    library: 'opus',
    kind: 'style',
    name: '合成样片',
    family: 'OPUS',
    note: '合成说明',
    coverSource: 'source',
    previewSource: 'source',
    authorization: {
      status: 'authorized',
      scope: '合成授权',
      licenseId: 'LIC-1',
      expiresAt: '2030-01-01T00:00:00.000Z',
    },
    createdByUserId: 'user-test',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

test('图鉴授权、示意封面与可引用样片分别判定', () => {
  assert.equal(authorizationActive(entryOf().authorization, NOW), true)
  const unauthorized: GalleryAuthorization = { ...entryOf().authorization, status: 'unauthorized' }
  const expired: GalleryAuthorization = {
    ...entryOf().authorization,
    expiresAt: '2020-01-01T00:00:00.000Z',
  }
  assert.equal(authorizationActive(unauthorized, NOW), false)
  assert.equal(authorizationActive(expired, NOW), false)
  assert.equal(entryReferenceAllowed(entryOf({ previewSource: 'source' }), NOW), true)
  assert.equal(entryStyleBindable(entryOf({ previewSource: 'adapted' }), NOW), true)
  assert.equal(entryReferenceAllowed(entryOf({ previewSource: 'adapted' }), NOW), false)
  assert.equal(entryReferenceAllowed(entryOf({ previewSource: 'hub-example' }), NOW), false)
  assert.equal(entryReferenceAllowed(entryOf({ previewSource: 'native' }), NOW), true)
  assert.equal(entryReferenceAllowed(entryOf({ previewSource: 'catalog' }), NOW), true)
  const illustrated = entryOf({
    entryKey: 'LOCAL-PET-HOOK',
    library: 'local',
    coverSource: 'illustration',
    previewSource: null,
  })
  assert.equal(entryReferenceAllowed(illustrated, NOW), false)
  assert.equal(entryStyleBindable(illustrated, NOW), true)
  assert.equal(entryReferenceAllowed(entryOf({ authorization: unauthorized }), NOW), false)
  assert.equal(entryReferenceAllowed(entryOf({ authorization: expired }), NOW), false)
  assert.equal(entryStyleBindable(entryOf({ authorization: unauthorized }), NOW), false)
})

test('模板来源只复制合法条目并拒绝未授权条目与伪造身份字段', () => {
  const parsed = parseCreateTemplateBody({ name: '原库模板', entryId: 'OPUS-001' })
  assert.equal(parsed.ok, true)
  const badRole = parseCreateTemplateBody({ name: '伪造', entryId: 'OPUS-001', workspaceId: 'w1' })
  assert.deepEqual(badRole, { ok: false, tampered: true })
  assert.equal(parseCreateTemplateBody({ name: '伪造', entryId: 'bad key' }).ok, false)
  assert.equal(parseCreateTemplateBody({ name: '未授权', entryId: 'UNAUTHORIZED', style: {} }).ok, false)
  assert.equal(parseAuthorization({ status: 'authorized', scope: 'x' }), undefined)
  assert.ok(parseAuthorization({ status: 'unauthorized', scope: 'x' }))
})

test('任务输入校验逐条绑定并拒绝重复键、未知身份字段', () => {
  const parsed = parseCreateTaskBody({
    title: '混批',
    templateId: 'tpl_synthetic',
    templateVersion: 1,
    items: [
      { itemKey: 'ref', label: '参考', binding: { kind: 'gallery-reference', entryId: 'OPUS-001' } },
      {
        itemKey: 'style',
        label: '示意',
        binding: { kind: 'gallery-style', entryId: 'LOCAL-PET-HOOK' },
      },
      { itemKey: 'history', label: '历史', binding: { kind: 'history-footage', clipId: 'hst_1' } },
      { itemKey: 'plain', label: '无绑定', binding: { kind: 'none' } },
    ],
  })
  assert.equal(parsed.ok, true)
  const duplicate = parseCreateTaskBody({
    title: '重复',
    templateId: 'tpl_synthetic',
    templateVersion: 1,
    items: [
      { itemKey: 'a', label: '一', binding: { kind: 'none' } },
      { itemKey: 'a', label: '二', binding: { kind: 'none' } },
    ],
  })
  assert.equal(duplicate.ok, false)
  const tampered = parseCreateTaskBody({
    title: '伪造',
    templateId: 'tpl_synthetic',
    templateVersion: 1,
    items: [{ itemKey: 'a', label: '一', binding: { kind: 'none' } }],
    ownerNamespace: 'ns_test',
  })
  assert.deepEqual(tampered, { ok: false, tampered: true })
  const badBinding = parseCreateTaskBody({
    title: '错误绑定',
    templateId: 'tpl_synthetic',
    templateVersion: 1,
    items: [{ itemKey: 'a', label: '一', binding: { kind: 'gallery-reference', entryId: 'bad key' } }],
  })
  assert.equal(badBinding.ok, false)
})

test('持久化模板快照与冻结任务校验摘要，篡改会被拒绝', () => {
  const snapshot = snapshotFromEntry(entryOf())
  const normalized = parseStyleTemplateSnapshotValue(snapshot)
  assert.ok(normalized)
  const parsed = parseTemplateSnapshot(normalized)
  const version = {
    templateId: 'tpl_00000000-0000-0000-0000-000000000000',
    version: 1,
    name: '合成模板',
    kind: 'editing-style' as const,
    workbench: 'cy' as const,
    snapshot: parsed.snapshot,
    snapshotHash: parsed.snapshotHash,
  }
  const frozen = frozenFromVersion(version, normalized)
  assert.deepEqual(parseStyleTemplateFrozen(frozen), frozen)
  assert.equal(parseStyleTemplateFrozen({ ...frozen, snapshotHash: '0'.repeat(64) }), undefined)
  assert.equal(
    parseStyleTemplateFrozen({
      ...frozen,
      style: { ...frozen.style, name: '被改写' },
    }),
    undefined,
  )
  assert.equal(
    parseStyleTemplateFrozen({
      ...frozen,
      snapshot: {
        ...frozen.snapshot,
        authorization: { ...frozen.snapshot.authorization, status: 'unauthorized' },
      },
    }),
    undefined,
  )
})

test('媒体端点为示意封面与可用样片生成不同且转义后的确定性 SVG', () => {
  const illustrated = entryOf({
    entryKey: 'LOCAL-PET-HOOK',
    name: '<script>alert(1)</script>',
    coverSource: 'illustration',
    previewSource: null,
  })
  const cover = entryMediaSvg(illustrated, 'cover', NOW)
  assert.match(cover, /示意封面/)
  assert.ok(!cover.includes('<script>'))
  assert.ok(cover.includes('&lt;script&gt;'))
  assert.equal(cover, entryMediaSvg(illustrated, 'cover', NOW))
  const reference = entryOf()
  const preview = entryMediaSvg(reference, 'preview', NOW)
  assert.match(preview, /可引用样片/)
  assert.match(preview, /原库样片/)
  assert.notEqual(entryMediaSvg(reference, 'cover', NOW), preview)
  const adapted = entryMediaSvg(entryOf({ previewSource: 'adapted' }), 'preview', NOW)
  assert.match(adapted, /不可作参考片/)
  const unauthorized = entryMediaSvg(
    entryOf({ authorization: { ...entryOf().authorization, status: 'unauthorized' } }),
    'preview',
    NOW,
  )
  assert.match(unauthorized, /未授权 · 不可引用/)
})

test('图鉴条目输入区分封面来源与样片来源', () => {
  const base = {
    entryKey: 'OPUS-001',
    library: 'opus',
    kind: 'style',
    name: '条目',
    family: 'OPUS',
    note: '',
    coverSource: 'illustration',
    previewSource: null,
    authorization: { status: 'authorized', scope: '授权', licenseId: 'LIC-1' },
  }
  assert.equal(parseCreateEntryBody(base).ok, true)
  assert.equal(parseCreateEntryBody({ ...base, coverSource: 'unknown' }).ok, false)
  assert.equal(parseCreateEntryBody({ ...base, previewSource: 'adapted' }).ok, true)
  assert.equal(parseCreateEntryBody({ ...base, previewSource: 'unknown' }).ok, false)
  assert.equal(parseCreateTaskBody({ title: 'x' }).ok, false)
  assert.equal(parseCreateTemplateBody({ name: 'x', entryId: 'OPUS-001' }).ok, true)
})
