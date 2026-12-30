import { createHash } from 'node:crypto'
import { expect } from '@playwright/test'
import { buildZip } from './support/manuscript-zip-fixture.mts'
import { runBusinessCall } from '../lib/business-api/contract.ts'
import { canvasPackage } from '../lib/business-api/ic.ts'
import { validPackage } from '../lib/ic/canvas/canvas-package-format.ts'
import { readZipEntry } from '../lib/zip-reader.ts'
import { denied, ok, project, target, test, time } from './business-ic-canvas-offline.mts'

const workspace = { id: target.workspaceId, name: '合成工作空间' }
const detail = {
  workspace,
  workbench: 'ic',
  label: '画布',
  entitlementId: 'active',
  role: 'member',
  canWrite: true,
  canConfigure: false,
  canManageMembers: false,
  projects: [],
} as const
const selection = [
  { id: 'board-2', version: 3 },
  { id: 'board-1', version: 3 },
]
const base = '/api/ic/canvas/w%201/canvases'
const second = base + '/board-2/archive'
const first = base + '/board-1/archive'

const fixtures = new Map<string, Uint8Array>()

async function makeZip(id: string, flaw: string) {
  const data = Buffer.from('合成媒体-' + id)
  const file = {
    storageKey: 'video:1',
    path: 'files/clip.mp4',
    mimeType: 'video/mp4',
    bytes: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
  }
  const { edges, media, ...body } = project.document
  const record = { id, title: '同名画布', createdAt: time, updatedAt: time, ...body, connections: edges }
  const manifest = {
    app: 'infinite-canvas',
    version: 3,
    exportedAt: time,
    projects: [{ project: record, files: [...media, file] }],
  }
  const content = flaw === 'digest' ? Buffer.alloc(data.length) : data
  return buildZip([
    { name: 'projects.json', data: Buffer.from(JSON.stringify(manifest)) },
    ...(flaw === 'missing'
      ? []
      : [{ name: file.path, data: content, ...(flaw === 'crc' ? { crcOverride: 0 } : {}) }]),
  ])
}

test.beforeAll(async () => {
  for (const id of ['board-1', 'board-2', 'other']) {
    for (const flaw of ['', 'missing', 'crc', 'digest', 'wrong']) {
      fixtures.set(id + flaw, await makeZip(id, flaw))
    }
  }
})

function member(id: string, version = '3', flaw = '') {
  const zip = fixtures.get(id + flaw)!
  return new Response(new Uint8Array(zip), {
    headers: { 'content-type': 'application/zip', 'x-canvas-version': version },
  })
}

function authorized(path: string) {
  if (path === '/api/auth/get-session') return ok({ user: { id: 'actor' } })
  if (path.endsWith('/workbenches/ic/projects')) return ok(detail)
  if (path === base) return ok({ canvases: selection.map((item) => ({ ...project, ...item })) })
  if (path === first) return member('board-1')
  if (path === second) return member('board-2')
  throw Error('意外出站 ' + path)
}

const exportZip = (items = selection) =>
  canvasPackage.exportCanvasSelectionArchive({ ...detail, projects: [] }, items)

test('IC-001 多选 ZIP 按选择顺序保留同名不同媒体，导出后可读取每个成员', async ({ http }) => {
  http.reply = authorized
  const snapshot = structuredClone(selection)
  const download = exportZip(snapshot)
  snapshot.reverse()
  const result = await download
  if (!result.ok) throw Error(result.error.code)
  expect(result.value.blob.type).toBe('application/zip')
  const bytes = new Uint8Array(await result.value.blob.arrayBuffer())
  const manifest = await readZipEntry(bytes, 'projects.json', 10000)
  const data: unknown = JSON.parse(new TextDecoder().decode(manifest))
  if (!validPackage(data)) throw Error('画布清单损坏')
  expect(data).toMatchObject({ app: 'infinite-canvas', version: 3 })
  expect(data.projects).toHaveLength(2)
  for (const [index, item] of selection.entries()) {
    const entry = data.projects[index]!
    expect(entry.project.id).toBe(item.id)
    expect(entry.files[0]!.storageKey).toBe('video:1')
    const media = await readZipEntry(bytes, entry.files[0]!.path, 128)
    expect(new TextDecoder().decode(media)).toBe('合成媒体-' + item.id)
  }
  expect(http.calls.filter(([, url]) => url.endsWith('/archive'))).toEqual([
    ['GET', second],
    ['GET', first],
  ])
})

test('IC-001 ZIP 遇到媒体缺失、损坏、错摘要或错画布即拒绝整包', async ({ http }) => {
  for (const flaw of ['missing', 'crc', 'digest', 'wrong']) {
    http.reply = (path) =>
      path === first ? member(flaw === 'wrong' ? 'other' : 'board-1', '3', flaw) : authorized(path)
    const result = await exportZip()
    expect(result).toMatchObject({ ok: false, error: { code: 'CANVAS_ARCHIVE_RESPONSE_INVALID' } })
    expect(result).not.toHaveProperty('value')
  }
})

test('IC-001 ZIP 读到变更版本、已删除或二次核对时版本被改，丢弃已有成果', async ({ http }) => {
  const stale = [
    { ...project, ...selection[0], version: 4 },
    { ...project, ...selection[1] },
  ]
  for (const fault of ['header', 'deleted', 'later']) {
    http.reply = (path) => {
      if (fault === 'header' && path === first) return member('board-1', '4')
      if (path === base) return ok({ canvases: fault === 'deleted' ? [] : stale })
      return authorized(path)
    }
    const result = await runBusinessCall(() => exportZip())
    expect(result).toMatchObject({ ok: false, error: { kind: 'version-conflict', status: 409 } })
  }
})

test('IC-001 ZIP 中途被撤权或切号不返回部分包，不降级为清单', async ({ http }) => {
  for (const fault of ['denied', 'actor', 'scope']) {
    let read = false
    http.reply = (path) => {
      if (path === first) {
        read = true
        if (fault === 'denied') return denied()
      }
      if (read && fault === 'actor' && path === '/api/auth/get-session') return ok({ user: { id: 'next' } })
      if (read && fault === 'scope' && path.endsWith('/workbenches/ic/projects'))
        return ok({ ...detail, entitlementId: 'new' })
      return authorized(path)
    }
    const result = await exportZip()
    expect(result).toMatchObject({ ok: false, error: { status: 403 } })
    expect(result).not.toHaveProperty('value')
  }
  expect(http.calls.every(([method]) => method === 'GET')).toBe(true)
})

test('IC-001 ZIP 空选、重复、非正版本或非法 ID 不读原件', async ({ http }) => {
  for (const items of [
    [],
    [selection[0]!, selection[0]!],
    [{ id: '..', version: 2 }],
    [{ id: 'x', version: 0 }],
  ]) {
    expect(await exportZip(items)).toMatchObject({ ok: false, error: { code: 'INVALID_CANVAS_INPUT' } })
  }
  expect(http.calls).toHaveLength(0)
})
