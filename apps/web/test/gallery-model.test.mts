import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  authorizationActive,
  bindingSourceId,
  bindingSummary,
  clipCardState,
  entryCardState,
  formatExpiry,
  galleryBasePath,
  galleryProjectBasePath,
  shortHash,
  taskSummaryOf,
  type GalleryClipView,
  type GalleryEntryView,
  type GalleryTaskView,
} from '../lib/gallery-model.ts'
import {
  parseClipResult,
  parseClips,
  parseEntries,
  parseTaskList,
  parseTaskResult,
  parseTemplate,
  parseTemplates,
} from '../lib/gallery-parsers.ts'

const auth = {
  status: 'authorized' as const,
  scope: '合成授权范围',
  licenseId: 'LIC-001',
  expiresAt: '2030-01-01T00:00:00.000Z',
}
const style = {
  entryId: 'OPUS-001',
  library: 'opus' as const,
  kind: 'style' as const,
  name: '原库参考样片',
  family: 'OPUS',
  note: '合成条目',
}
const cover = { source: 'source' as const, label: '原库封面' }
const preview = { source: 'source' as const, label: '原库样片' }

function entryValue(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    entryId: 'OPUS-001',
    library: 'opus',
    kind: 'style',
    name: '原库参考样片',
    family: 'OPUS',
    note: '合成条目',
    cover,
    preview,
    coverSource: 'source',
    previewSource: 'source',
    authorization: auth,
    authorizationActive: true,
    referenceAllowed: true,
    styleBindable: true,
    createdAt: '2026-12-24T08:00:00.000Z',
    updatedAt: '2026-12-24T08:00:00.000Z',
    ...overrides,
  }
}

function templateCore(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    templateId: 'tpl-1',
    version: 1,
    name: '合成模板',
    kind: 'editing-style',
    workbench: 'cy',
    style,
    cover,
    preview,
    authorization: auth,
    snapshotHash: 'a'.repeat(64),
    ...overrides,
  }
}

function clipValue(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    clipId: 'hst-1',
    projectId: 'prj-1',
    title: '合成历史成片',
    version: 2,
    status: 'ready',
    authorization: auth,
    authorizationActive: true,
    referenceAllowed: true,
    createdAt: '2026-12-24T08:00:00.000Z',
    updatedAt: '2026-12-24T08:00:00.000Z',
    ...overrides,
  }
}

function taskValue(): Record<string, unknown> {
  return {
    taskId: 'gts-1',
    projectId: 'prj-1',
    title: '混批任务',
    template: templateCore(),
    items: [
      {
        position: 0,
        itemKey: 'item-1',
        label: '图鉴参考片',
        binding: {
          kind: 'gallery-reference',
          entryId: 'OPUS-001',
          name: '原库参考样片',
          library: 'opus',
          family: 'OPUS',
          cover,
          preview,
          authorization: auth,
        },
      },
      {
        position: 1,
        itemKey: 'item-2',
        label: '历史成片',
        binding: {
          kind: 'history-footage',
          clipId: 'hst-1',
          title: '合成历史成片',
          version: 2,
          authorization: auth,
        },
      },
      { position: 2, itemKey: 'item-3', label: '不绑定', binding: { kind: 'none' } },
    ],
    createdAt: '2026-12-24T08:00:00.000Z',
  }
}

test('图鉴模型区分示意封面、可引用样片与授权状态', () => {
  const base: GalleryEntryView = {
    entryId: 'OPUS-001',
    library: 'opus',
    kind: 'style',
    name: '原库参考样片',
    family: 'OPUS',
    note: '',
    cover,
    preview,
    coverSource: 'source',
    previewSource: 'source',
    authorization: auth,
    authorizationActive: true,
    referenceAllowed: true,
    styleBindable: true,
    createdAt: '2026-12-24T08:00:00.000Z',
    updatedAt: '2026-12-24T08:00:00.000Z',
  }
  assert.equal(entryCardState(base), '可引用为参考片')
  assert.equal(
    entryCardState({
      ...base,
      cover: { source: 'illustration', label: '示意封面' },
      preview: null,
      coverSource: 'illustration',
      previewSource: null,
      referenceAllowed: false,
    }),
    '示意封面 · 不可作参考片 · 仅可绑定风格',
  )
  assert.equal(
    entryCardState({ ...base, referenceAllowed: false, styleBindable: false }),
    '未授权或已过期 · 不可引用',
  )
  const clip: GalleryClipView = {
    clipId: 'hst-1',
    projectId: 'prj-1',
    title: '合成历史成片',
    version: 2,
    status: 'ready',
    authorization: auth,
    authorizationActive: true,
    referenceAllowed: true,
    createdAt: '2026-12-24T08:00:00.000Z',
    updatedAt: '2026-12-24T08:00:00.000Z',
  }
  assert.equal(clipCardState(clip), '可作历史成片参考')
  assert.equal(clipCardState({ ...clip, status: 'deleted' }), '已删除 · 新建任务不可引用 · 旧任务仍保留')
  assert.equal(authorizationActive(auth, Date.parse('2026-12-24T00:00:00.000Z')), true)
  assert.equal(authorizationActive(auth, Date.parse('2031-01-01T00:00:00.000Z')), false)
  assert.equal(authorizationActive({ ...auth, status: 'expired' }), false)
  assert.equal(formatExpiry(null), '长期有效')
  assert.equal(formatExpiry(auth.expiresAt), '2030-01-01 到期')
  assert.equal(shortHash('a'.repeat(64)), 'aaaaaaaa…aaaaaaaa')
  assert.equal(shortHash('short'), 'short')
  assert.equal(galleryBasePath('ws 1'), '/api/workbench/workspaces/ws%201/workbenches/cy/gallery')
  assert.equal(galleryProjectBasePath('/base', 'prj 1'), '/base/projects/prj%201')
})

test('图鉴解析器解析条目与模板', () => {
  assert.equal(parseEntries({ status: 'ok', entries: [entryValue()] })?.length, 1)
  assert.equal(
    parseEntries({
      status: 'ok',
      entries: [
        entryValue({
          cover: { source: 'illustration', label: '示意封面' },
          preview: null,
          previewSource: null,
        }),
      ],
    })?.[0]?.preview,
    null,
  )
  assert.equal(parseEntries({ status: 'ok', entries: [entryValue({ previewSource: 'unknown' })] }), undefined)
  assert.equal(
    parseEntries({ status: 'ok', entries: [entryValue({ authorization: { status: 'bad' } })] }),
    undefined,
  )
  const template = parseTemplate({
    status: 'ok',
    template: { ...templateCore(), status: 'active', latestVersion: 2 },
  })
  assert.equal(template?.version, 1)
  assert.equal(template?.latestVersion, 2)
  assert.equal(
    parseTemplates({ status: 'ok', templates: [{ ...templateCore(), status: 'retired', latestVersion: 1 }] })
      ?.length,
    1,
  )
  assert.equal(
    parseTemplate({
      status: 'ok',
      template: { ...templateCore({ workbench: 'ic' }), status: 'active', latestVersion: 1 },
    }),
    undefined,
  )
})

test('图鉴解析器解析历史成片与任务回读', () => {
  assert.equal(parseClips({ status: 'ok', clips: [clipValue()] })?.length, 1)
  assert.equal(parseClipResult({ status: 'ok', clip: clipValue({ status: 'deleted' }) })?.status, 'deleted')
  assert.equal(parseClips({ status: 'ok', clips: [clipValue({ status: 'unknown' })] }), undefined)
  const task = parseTaskResult({ status: 'ok', task: taskValue() })
  assert.equal(task?.items.length, 3)
  assert.equal(task?.items[0]?.binding.kind, 'gallery-reference')
  assert.equal(task?.template.snapshotHash, 'a'.repeat(64))
})

test('图鉴解析器拒绝伪造绑定与缺失字段', () => {
  const forged = taskValue()
  const items = forged.items as Record<string, unknown>[]
  items[0] = { ...items[0], binding: { kind: 'gallery-reference', entryId: 'OPUS-001' } }
  assert.equal(parseTaskResult({ status: 'ok', task: forged }), undefined)
  const badBinding = taskValue()
  ;(badBinding.items as Record<string, unknown>[])[1] = {
    position: 1,
    itemKey: 'item-2',
    label: '历史成片',
    binding: {
      kind: 'history-footage',
      clipId: 'hst-1',
      title: '合成历史成片',
      version: '2',
      authorization: auth,
    },
  }
  assert.equal(parseTaskResult({ status: 'ok', task: badBinding }), undefined)
  assert.equal(parseTaskResult({ status: 'error', task: taskValue() }), undefined)
  assert.equal(parseTaskList({ status: 'ok', tasks: [{ taskId: 'gts-1' }] }), undefined)
  assert.equal(
    parseTaskList({
      status: 'ok',
      tasks: [
        {
          taskId: 'gts-1',
          projectId: 'prj-1',
          title: '混批任务',
          templateId: 'tpl-1',
          templateVersion: 2,
          templateName: '合成模板',
          createdAt: '2026-12-24T08:00:00.000Z',
        },
      ],
    })?.[0]?.templateVersion,
    2,
  )
})

test('绑定摘要与任务摘要保留模板版本与来源', () => {
  const task = parseTaskResult({ status: 'ok', task: taskValue() })
  assert.ok(task)
  const summary = taskSummaryOf(task satisfies GalleryTaskView)
  assert.equal(summary.templateId, 'tpl-1')
  assert.equal(summary.templateVersion, 1)
  assert.equal(summary.templateName, '合成模板')
  assert.equal(bindingSourceId(task.items[0]!.binding), 'OPUS-001')
  assert.equal(bindingSourceId(task.items[1]!.binding), 'hst-1')
  assert.equal(bindingSourceId(task.items[2]!.binding), '')
  assert.equal(bindingSummary(task.items[0]!.binding), '图鉴参考片 · 原库参考样片（OPUS-001）')
  assert.equal(bindingSummary(task.items[1]!.binding), '历史成片 · 合成历史成片 · 版本 2')
  assert.equal(bindingSummary(task.items[2]!.binding), '不绑定图鉴或历史成片')
})
