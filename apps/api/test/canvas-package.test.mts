import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CanvasError, CanvasProjectStore, parseCanvasPackage } from '../src/canvas/index.ts'
import type { CanvasErrorCode, CanvasScope } from '../src/canvas/index.ts'

type Raw = Record<string, unknown>

const scope: CanvasScope = {
  workspaceId: 'ws_pkg',
  workbench: 'ic',
  ownerNamespace: `ns_${'d'.repeat(32)}`,
}
const otherScope: CanvasScope = {
  workspaceId: 'ws_pkg_other',
  workbench: 'ic',
  ownerNamespace: `ns_${'e'.repeat(32)}`,
}
const mediaDigests: Readonly<Record<string, string>> = {
  'video:one': '1'.repeat(64),
  'audio:two': '2'.repeat(64),
  'audio:three': '3'.repeat(64),
  'audio:four': '4'.repeat(64),
}

function errorCode(code: CanvasErrorCode) {
  return (error: unknown) => error instanceof CanvasError && error.code === code
}

function expectCode(run: () => unknown, code: CanvasErrorCode): void {
  assert.throws(run, errorCode(code))
}

function makeStore(): CanvasProjectStore {
  let clock = 0
  let serial = 0
  return new CanvasProjectStore({
    now: () => new Date(Date.UTC(2026, 11, 24, 0, 0, clock++)).toISOString(),
    nextId: () => `prj_pkg_${String(++serial).padStart(3, '0')}`,
  })
}

function legacyNode(
  id: string,
  type: string,
  title: string,
  metadata: Record<string, unknown>,
): Record<string, unknown> {
  return { id, type, title, position: { x: 10, y: 20 }, width: 340, height: 160, metadata }
}

function legacyNodes(): Record<string, unknown>[] {
  return [
    legacyNode('video-1', 'video', 'cuts.mp4', {
      content: 'blob:legacy-video',
      storageKey: 'video:one',
      status: 'success',
      mimeType: 'video/mp4',
      bytes: 136132,
      groupId: 'group-1',
    }),
    legacyNode('audio-1', 'audio', 'cuts.mp4 音频.wav', {
      content: 'blob:legacy-audio-cut',
      storageKey: 'audio:two',
      status: 'success',
      mimeType: 'audio/wav',
      bytes: 96300,
    }),
    legacyNode('audio-2', 'audio', 'pace.wav', {
      content: 'blob:legacy-pace',
      storageKey: 'audio:three',
      status: 'success',
      mimeType: 'audio/wav',
      bytes: 383380,
    }),
    legacyNode('audio-3', 'audio', 'pace.wav 截取.wav', {
      content: 'blob:legacy-trim',
      storageKey: 'audio:four',
      status: 'success',
      mimeType: 'audio/wav',
      bytes: 128398,
    }),
    legacyNode('text-1', 'text', '湖边走读剪贴板\n第一行看落日，第二行看水面。', {
      content: '湖边走读剪贴板\n第一行看落日，第二行看水面。',
      status: 'success',
      fontSize: 14,
      groupId: 'group-1',
    }),
    legacyNode('group-1', 'group', '组', { status: 'idle' }),
  ]
}

function legacyFiles(): Record<string, unknown>[] {
  return [
    {
      storageKey: 'video:one',
      path: 'projects/legacy/files/video_one.mp4',
      mimeType: 'video/mp4',
      bytes: 136132,
    },
    {
      storageKey: 'audio:two',
      path: 'projects/legacy/files/audio_two.wav',
      mimeType: 'audio/wav',
      bytes: 96300,
    },
    {
      storageKey: 'audio:three',
      path: 'projects/legacy/files/audio_three.wav',
      mimeType: 'audio/wav',
      bytes: 383380,
    },
    {
      storageKey: 'audio:four',
      path: 'projects/legacy/files/audio_four.wav',
      mimeType: 'audio/wav',
      bytes: 128398,
    },
  ]
}

function rawPackage(): Raw {
  return {
    app: 'infinite-canvas',
    version: 3,
    exportedAt: '2026-12-24T00:00:00.000Z',
    projects: [
      {
        project: {
          id: 'legacy-doc',
          title: '湖边走读 · 裁剪与分组',
          createdAt: '2026-12-23T04:51:06.541Z',
          updatedAt: '2026-12-23T04:55:05.536Z',
          nodes: legacyNodes(),
          connections: [
            { id: 'conn-1', fromNodeId: 'video-1', toNodeId: 'audio-1' },
            { id: 'conn-2', fromNodeId: 'audio-2', toNodeId: 'audio-3', referenceOrder: 0 },
          ],
          chatSessions: [
            {
              id: 'session-1',
              title: '分镜讨论',
              messages: [{ id: 'message-1', role: 'user', content: '保留原始剪辑顺序' }],
              agentState: {
                phase: 'script',
                approvedNodeIds: [],
                referenceNodeIds: [],
                pendingTaskIds: [],
                completedTaskIds: [],
              },
              protocolMessages: [],
              codexThreadId: 'thread-local',
              codexServiceId: 'service-local',
              createdAt: '2026-12-23T04:51:06.541Z',
              updatedAt: '2026-12-23T04:52:06.541Z',
            },
          ],
          activeChatId: 'session-1',
          agentConfig: {
            mode: 'api',
            textApiMode: 'chat',
            autoGenerateMedia: false,
            imageQuality: 'high',
            imageSize: '1024x1024',
            videoQuality: 'high',
            videoSize: '1280x720',
          },
          autoTitlePending: true,
          backgroundMode: 'lines',
          showImageInfo: false,
          viewport: { x: 0, y: 0, k: 1 },
          sidePanel: { open: false, width: 312 },
          agentPanel: { open: true, width: 420 },
        },
        files: legacyFiles(),
      },
    ],
  }
}

function expectInvalidPackage(mutate: (pkg: Raw) => void): void {
  const pkg = rawPackage()
  mutate(pkg)
  assert.throws(() => parseCanvasPackage(pkg, { mediaDigests }), errorCode('INVALID_CANVAS_PACKAGE'))
}

test('导入原始 v3 包恢复 6 节点 2 连线 4 媒体及分组、摘要和端口', () => {
  const imported = parseCanvasPackage(rawPackage(), { mediaDigests })
  assert.equal(imported.length, 1)
  const item = imported[0]!
  assert.equal(item.sourceId, 'legacy-doc')
  assert.equal(item.name, '湖边走读 · 裁剪与分组')
  assert.equal(item.createdAt, '2026-12-23T04:51:06.541Z')
  const doc = item.document
  assert.equal(doc.nodes.length, 6)
  assert.equal(doc.edges.length, 2)
  assert.equal(doc.media.length, 4)
  assert.deepEqual(doc.viewport, { x: 0, y: 0, k: 1 })
  assert.equal(doc.backgroundMode, 'lines')
  assert.deepEqual(
    doc.nodes.filter((node) => node.metadata.groupId === 'group-1').map((node) => node.id),
    ['video-1', 'text-1'],
  )
  assert.deepEqual(
    doc.media.map((entry) => entry.sha256),
    ['1'.repeat(64), '2'.repeat(64), '3'.repeat(64), '4'.repeat(64)],
  )
  assert.deepEqual(doc.nodes[0]!.ports, [
    { id: 'in', direction: 'input', mediaType: 'any' },
    { id: 'out', direction: 'output', mediaType: 'any' },
  ])
  assert.deepEqual([doc.edges[0]!.fromPortId, doc.edges[0]!.toPortId], ['out', 'in'])
  assert.equal(doc.edges[1]!.referenceOrder, 0)
  assert.equal(doc.chatSessions.length, 1)
  assert.equal(doc.chatSessions[0]!.codexThreadId, undefined)
  assert.equal(doc.chatSessions[0]!.codexServiceId, undefined)
  assert.equal(doc.activeChatId, 'session-1')
  assert.equal(doc.agentConfig?.mode, 'api')
  assert.equal(doc.autoTitlePending, false)
  assert.deepEqual(doc.sidePanel, { open: false, width: 312 })
  assert.deepEqual(doc.agentPanel, { open: true, width: 420 })
})

test('导入包兼容原版无摘要文件，校验格式、必需字段和显式摘要', () => {
  const undigested = parseCanvasPackage(rawPackage())
  assert.equal(undigested[0]!.document.media.length, 4)
  assert.ok(undigested[0]!.document.media.every((entry) => entry.sha256 === undefined))
  assert.throws(
    () => parseCanvasPackage(rawPackage(), { mediaDigests: { 'video:one': 'bad-digest' } }),
    errorCode('INVALID_CANVAS_PACKAGE'),
  )
  expectInvalidPackage((pkg) => {
    pkg.app = 'other-app'
  })
  expectInvalidPackage((pkg) => {
    pkg.version = 2
  })
  expectInvalidPackage((pkg) => {
    pkg.extra = true
  })
  expectInvalidPackage((pkg) => {
    ;(pkg.projects as Raw[])[0]!.project = { id: 'missing-fields' }
  })
  expectInvalidPackage((pkg) => {
    const project = (pkg.projects as Raw[])[0]!.project as Raw
    project.title = ''
  })
  expectInvalidPackage((pkg) => {
    const project = (pkg.projects as Raw[])[0]!.project as Raw
    project.createdAt = 'not-a-time'
  })
  expectInvalidPackage((pkg) => {
    const project = (pkg.projects as Raw[])[0]!.project as Raw
    ;(project.nodes as Raw[])[1]!.id = 'video-1'
  })
  expectInvalidPackage((pkg) => {
    const project = (pkg.projects as Raw[])[0]!.project as Raw
    ;(project.nodes as Raw[])[0]!.type = 'unknown'
  })
  expectInvalidPackage((pkg) => {
    const project = (pkg.projects as Raw[])[0]!.project as Raw
    ;(project.connections as Raw[])[0]!.toNodeId = 'missing-node'
  })
  expectInvalidPackage((pkg) => {
    const files = (pkg.projects as Raw[])[0]!.files as Raw[]
    files[0]!.path = '../escape.bin'
  })
  expectInvalidPackage((pkg) => {
    const files = (pkg.projects as Raw[])[0]!.files as Raw[]
    files[0]!.sha256 = 'bad-digest'
  })
})

test('原始包导入存储后重开，导出再导入保留分组、摘要、端口和连线', () => {
  const store = makeStore()
  const created = store.importPackage({ scope, package: rawPackage(), mediaDigests })
  assert.equal(created.length, 1)
  const project = created[0]!
  assert.notEqual(project.id, 'legacy-doc')
  assert.equal(project.version, 1)
  assert.equal(project.name, '湖边走读 · 裁剪与分组')
  assert.equal(project.createdAt, '2026-12-23T04:51:06.541Z')
  const reopened = store.open({ scope, projectId: project.id })
  assert.deepEqual(reopened, project)
  const exported = store.exportPackage({
    scope,
    projectIds: [project.id],
    exportedAt: '2026-12-25T00:00:00.000Z',
  })
  assert.equal(exported.app, 'infinite-canvas')
  assert.equal(exported.version, 3)
  assert.equal(exported.exportedAt, '2026-12-25T00:00:00.000Z')
  const item = exported.projects[0]!
  assert.equal(item.project.title, project.name)
  assert.equal(item.files.length, 4)
  assert.deepEqual(
    item.files.map((entry) => entry.sha256),
    ['1'.repeat(64), '2'.repeat(64), '3'.repeat(64), '4'.repeat(64)],
  )
  assert.deepEqual(item.project.chatSessions, reopened.document.chatSessions)
  assert.equal(item.project.activeChatId, 'session-1')
  assert.deepEqual(item.project.agentConfig, reopened.document.agentConfig)
  assert.equal(item.project.autoTitlePending, false)
  assert.deepEqual(item.project.sidePanel, { open: false, width: 312 })
  assert.deepEqual(item.project.agentPanel, { open: true, width: 420 })
  assert.deepEqual(item.project.nodes[0]!.ports, [
    { id: 'in', direction: 'input', mediaType: 'any' },
    { id: 'out', direction: 'output', mediaType: 'any' },
  ])
  assert.equal(item.project.connections[0]!.fromPortId, 'out')
  assert.equal(item.project.connections[0]!.toPortId, 'in')
  const json = JSON.parse(JSON.stringify(exported)) as unknown
  const parsedAgain = parseCanvasPackage(json)
  assert.equal(parsedAgain.length, 1)
  assert.deepEqual(parsedAgain[0]!.document, reopened.document)
  const importedAgain = store.importPackage({ scope: otherScope, package: json })
  assert.equal(importedAgain.length, 1)
  assert.notEqual(importedAgain[0]!.id, project.id)
  assert.deepEqual(importedAgain[0]!.document, reopened.document)
  assert.deepEqual(store.open({ scope, projectId: project.id }), project)
})

test('导出包导入生成独立同名副本，非法包失败不改变现有项目', () => {
  const store = makeStore()
  const first = store.importPackage({ scope, package: rawPackage(), mediaDigests })[0]!
  const exported = store.exportPackage({ scope, projectIds: [first.id] })
  const json = JSON.parse(JSON.stringify(exported)) as unknown
  const second = store.importPackage({ scope, package: json })[0]!
  assert.notEqual(second.id, first.id)
  assert.equal(second.name, first.name)
  assert.deepEqual(second.document, first.document)
  const renamed = store.rename({
    scope,
    projectId: second.id,
    expectedVersion: 1,
    name: '副本改名',
  })
  assert.equal(renamed.version, 2)
  assert.deepEqual(store.open({ scope, projectId: first.id }), first)
  assert.equal(store.list({ scope }).length, 2)
  const broken = rawPackage()
  broken.projects = [(broken.projects as Raw[])[0]!, { project: { id: 'bad' }, files: [] }]
  const before = store.list({ scope, includeDeleted: true })
  assert.throws(
    () => store.importPackage({ scope, package: broken, mediaDigests }),
    errorCode('INVALID_CANVAS_PACKAGE'),
  )
  assert.deepEqual(store.list({ scope, includeDeleted: true }), before)
  assert.deepEqual(store.open({ scope, projectId: first.id }), first)
})

test('导出包仅限当前命名空间与有效项目，返回副本与项目隔离', () => {
  const store = makeStore()
  const first = store.importPackage({ scope, package: rawPackage(), mediaDigests })[0]!
  expectCode(
    () => store.exportPackage({ scope: otherScope, projectIds: [first.id] }),
    'CANVAS_PROJECT_NOT_FOUND',
  )
  expectCode(() => store.exportPackage({ scope, projectIds: ['prj_missing'] }), 'CANVAS_PROJECT_NOT_FOUND')
  expectCode(() => store.exportPackage({ scope, projectIds: [] }), 'INVALID_CANVAS_INPUT')
  const exported = store.exportPackage({ scope })
  assert.equal(exported.projects.length, 1)
  const node = exported.projects[0]!.project.nodes[0]!
  node.title = '被外部改动'
  exported.projects[0]!.files[0]!.sha256 = 'f'.repeat(64)
  const original = store.open({ scope, projectId: first.id })
  assert.equal(original.document.nodes[0]!.title, 'cuts.mp4')
  assert.equal(original.document.media[0]!.sha256, '1'.repeat(64))
  const again = store.exportPackage({ scope, projectIds: [first.id] })
  assert.equal(again.projects[0]!.files[0]!.sha256, '1'.repeat(64))
})
