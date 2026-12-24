import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CanvasError,
  createEmptyCanvasDocument,
  exportCanvasDocument,
  parseCanvasDocument,
} from '../src/canvas/index.ts'
import type {
  CanvasDocument,
  CanvasEdge,
  CanvasErrorCode,
  CanvasJsonObject,
  CanvasMediaSummary,
  CanvasNode,
  CanvasNodePort,
} from '../src/canvas/index.ts'

type Raw = Record<string, unknown>

function digest(digit: string): string {
  return digit.repeat(64)
}

function portTypeFor(type: CanvasNode['type']): CanvasNodePort['mediaType'] {
  if (type === 'video' || type === 'audio' || type === 'image' || type === 'text') return type
  return 'any'
}

function ports(mediaType: CanvasNodePort['mediaType']): CanvasNodePort[] {
  return [
    { id: 'in', direction: 'input', mediaType },
    { id: 'out', direction: 'output', mediaType },
  ]
}

function mediaNode(
  id: string,
  type: CanvasNode['type'],
  title: string,
  storageKey: string,
  extra: CanvasJsonObject = {},
): CanvasNode {
  return {
    id,
    type,
    title,
    position: { x: 10, y: 20 },
    width: 340,
    height: 160,
    ports: ports(portTypeFor(type)),
    metadata: { storageKey, status: 'success', ...extra },
  }
}

function mediaEntry(
  storageKey: string,
  path: string,
  mimeType: string,
  bytes: number,
  sha256: string,
): CanvasMediaSummary {
  return { storageKey, path, mimeType, bytes, sha256 }
}

function fixtureEdges(): CanvasEdge[] {
  return [
    {
      id: 'edge-video-audio',
      fromNodeId: 'video-1',
      fromPortId: 'out',
      toNodeId: 'audio-1',
      toPortId: 'in',
    },
    {
      id: 'edge-pace-trim',
      fromNodeId: 'audio-2',
      fromPortId: 'out',
      toNodeId: 'audio-3',
      toPortId: 'in',
      referenceOrder: 0,
    },
  ]
}

function fixtureMedia(): CanvasMediaSummary[] {
  return [
    mediaEntry('video:one', 'projects/prj-doc/files/video_one.mp4', 'video/mp4', 136132, digest('1')),
    mediaEntry('audio:two', 'projects/prj-doc/files/audio_two.wav', 'audio/wav', 96300, digest('2')),
    mediaEntry('audio:three', 'projects/prj-doc/files/audio_three.wav', 'audio/wav', 383380, digest('3')),
    mediaEntry('audio:four', 'projects/prj-doc/files/audio_four.wav', 'audio/wav', 128398, digest('4')),
  ]
}

function fixtureNodes(): CanvasNode[] {
  return [
    mediaNode('video-1', 'video', 'cuts.mp4', 'video:one', {
      mimeType: 'video/mp4',
      bytes: 136132,
      naturalWidth: 480,
      naturalHeight: 270,
      groupId: 'group-1',
    }),
    mediaNode('audio-1', 'audio', 'cuts.mp4 音频.wav', 'audio:two', {
      mimeType: 'audio/wav',
      bytes: 96300,
    }),
    mediaNode('audio-2', 'audio', 'pace.wav', 'audio:three', {
      mimeType: 'audio/wav',
      bytes: 383380,
    }),
    mediaNode('audio-3', 'audio', 'pace.wav 截取.wav', 'audio:four', {
      mimeType: 'audio/wav',
      bytes: 128398,
    }),
    {
      id: 'text-1',
      type: 'text',
      title: '湖边走读剪贴板\n第一行看落日，第二行看水面。',
      position: { x: 90.7, y: 168.2 },
      width: 340,
      height: 240,
      ports: ports('text'),
      metadata: {
        content: '湖边走读剪贴板\n第一行看落日，第二行看水面。',
        status: 'success',
        fontSize: 14,
        groupId: 'group-1',
      },
    },
    {
      id: 'group-1',
      type: 'group',
      title: '组',
      position: { x: 66.7, y: 144.2 },
      width: 727.2,
      height: 319.7,
      ports: [],
      metadata: { status: 'idle' },
    },
  ]
}

function fixtureDocument(): CanvasDocument {
  const nodes = fixtureNodes()
  return {
    viewport: { x: 12.5, y: -30, k: 1.25 },
    backgroundMode: 'dots',
    showImageInfo: true,
    nodes,
    edges: fixtureEdges(),
    media: fixtureMedia(),
    chatSessions: [
      {
        id: 'session-1',
        title: '分镜讨论',
        messages: [],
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
    autoTitlePending: false,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}

function rawDocument(): Raw {
  return JSON.parse(JSON.stringify(fixtureDocument())) as Raw
}

function documentError(error: unknown): boolean {
  return error instanceof CanvasError && error.code === 'INVALID_CANVAS_DOCUMENT'
}

function expectInvalid(mutate: (doc: Raw) => void): void {
  const doc = rawDocument()
  mutate(doc)
  assert.throws(() => parseCanvasDocument(doc), documentError)
}

function errorCode(code: CanvasErrorCode) {
  return (error: unknown) => error instanceof CanvasError && error.code === code
}

test('画布文档往返保留 6 节点 2 连线 4 媒体的分组、摘要、端口和连线', () => {
  const original = fixtureDocument()
  const source = JSON.parse(JSON.stringify(original)) as unknown
  const parsed = parseCanvasDocument(source)
  assert.deepEqual(parsed, original)
  assert.equal(parsed.nodes.length, 6)
  assert.equal(parsed.edges.length, 2)
  assert.equal(parsed.media.length, 4)
  assert.deepEqual(
    parsed.nodes.filter((node) => node.metadata.groupId === 'group-1').map((node) => node.id),
    ['video-1', 'text-1'],
  )
  assert.equal(parsed.nodes.find((node) => node.id === 'group-1')?.type, 'group')
  assert.deepEqual(
    parsed.media.map((entry) => [entry.storageKey, entry.sha256]),
    original.media.map((entry) => [entry.storageKey, entry.sha256]),
  )
  const firstEdge = parsed.edges[0]!
  assert.deepEqual(
    [firstEdge.fromNodeId, firstEdge.fromPortId, firstEdge.toNodeId, firstEdge.toPortId],
    ['video-1', 'out', 'audio-1', 'in'],
  )
  assert.deepEqual(parsed.edges[1]!.referenceOrder, 0)
  assert.deepEqual(parsed.nodes.find((node) => node.id === 'video-1')?.ports, ports('video'))
  assert.deepEqual(parsed.chatSessions, original.chatSessions)
  assert.equal(parsed.activeChatId, 'session-1')
  assert.deepEqual(parsed.agentConfig, original.agentConfig)
  assert.deepEqual(parsed.sidePanel, { open: true, width: 280 })
  assert.deepEqual(parsed.agentPanel, { open: false, width: 390 })
  const exported = exportCanvasDocument(parsed)
  assert.deepEqual(exported, original)
  parsed.nodes[0]!.title = '本地改写'
  parsed.media[0]!.bytes = 1
  ;(parsed.chatSessions[0]!.messages as unknown[]).push('changed')
  parsed.agentConfig!.mode = 'codex'
  assert.deepEqual(exported, original)
  const roundTripped = parseCanvasDocument(JSON.parse(JSON.stringify(exported)) as unknown)
  assert.deepEqual(roundTripped, original)
})

test('解析结果与调用方输入和导出副本互不共享引用', () => {
  const source = fixtureDocument()
  source.nodes[0]!.metadata.nested = { list: [1, 2] }
  const parsed = parseCanvasDocument(source)
  source.nodes[0]!.title = '改输入'
  source.nodes[0]!.metadata.nested = { list: [9] }
  source.media[0]!.sha256 = digest('f')
  assert.equal(parsed.nodes[0]!.title, 'cuts.mp4')
  assert.equal(parsed.media[0]!.sha256, digest('1'))
  assert.deepEqual(parsed.nodes[0]!.metadata.nested, { list: [1, 2] })
  const exported = exportCanvasDocument(parsed)
  parsed.nodes[0]!.metadata.changed = true
  assert.equal((exported.nodes[0]!.metadata as Record<string, unknown>).changed, undefined)
  assert.deepEqual(exported.nodes[0]!.metadata.nested, { list: [1, 2] })
})

test('缺少端口声明的节点补齐默认输入输出端口并解出缺省连线端口', () => {
  const raw = rawDocument()
  for (const field of [
    'chatSessions',
    'activeChatId',
    'agentConfig',
    'autoTitlePending',
    'sidePanel',
    'agentPanel',
  ]) {
    delete raw[field]
  }
  for (const node of raw.nodes as Raw[]) delete node.ports
  delete (raw.edges as Raw[])[0]!.fromPortId
  delete (raw.edges as Raw[])[0]!.toPortId
  const parsed = parseCanvasDocument(raw)
  assert.deepEqual(parsed.nodes.find((node) => node.id === 'video-1')?.ports, [
    { id: 'in', direction: 'input', mediaType: 'any' },
    { id: 'out', direction: 'output', mediaType: 'any' },
  ])
  assert.equal(parsed.edges[0]!.fromPortId, 'out')
  assert.equal(parsed.edges[0]!.toPortId, 'in')
  assert.deepEqual(parsed.chatSessions, [])
  assert.equal(parsed.activeChatId, null)
  assert.equal(parsed.agentConfig, null)
  assert.equal(parsed.autoTitlePending, false)
  assert.deepEqual(parsed.sidePanel, { open: true, width: 280 })
  assert.deepEqual(parsed.agentPanel, { open: false, width: 390 })
})

test('画布文档拒绝重复标识、缺失引用与错误分组', () => {
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[1]!.id = 'video-1'
  })
  expectInvalid((doc) => {
    ;(doc.edges as Raw[])[1]!.id = 'edge-video-audio'
  })
  expectInvalid((doc) => {
    ;(doc.media as Raw[])[1]!.storageKey = 'video:one'
  })
  expectInvalid((doc) => {
    ;(doc.edges as Raw[])[0]!.toNodeId = 'missing-node'
  })
  expectInvalid((doc) => {
    ;(doc.edges as Raw[])[0]!.fromPortId = 'in'
  })
  expectInvalid((doc) => {
    ;(doc.edges as Raw[])[0]!.toPortId = 'out'
  })
  expectInvalid((doc) => {
    ;(doc.edges as Raw[])[0]!.fromPortId = 'missing-port'
  })
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[1]!.metadata = { storageKey: 'audio:missing' }
  })
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[4]!.metadata = { groupId: 'missing-group' }
  })
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[4]!.metadata = { groupId: 'audio-1' }
  })
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[5]!.metadata = { groupId: 'group-1' }
  })
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[0]!.ports = [
      { id: 'out', direction: 'output', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ]
  })
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[0]!.ports = [{ id: 'out', direction: 'sideways', mediaType: 'any' }]
  })
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[0]!.ports = [{ id: 'out', direction: 'output', mediaType: 'sheet' }]
  })
})

test('画布文档拒绝非法字段、媒体摘要与不安全路径', () => {
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[0]!.type = 'unknown'
  })
  expectInvalid((doc) => {
    ;(doc.nodes as Raw[])[0]!.width = -1
  })
  expectInvalid((doc) => {
    ;(doc.viewport as Raw).k = 0
  })
  expectInvalid((doc) => {
    ;(doc.media as Raw[])[0]!.sha256 = 'abc'
  })
  expectInvalid((doc) => {
    ;(doc.media as Raw[])[0]!.sha256 = digest('A')
  })
  expectInvalid((doc) => {
    ;(doc.media as Raw[])[0]!.bytes = 1.5
  })
  expectInvalid((doc) => {
    ;(doc.media as Raw[])[0]!.path = '../escape.bin'
  })
  expectInvalid((doc) => {
    ;(doc.media as Raw[])[0]!.path = '/absolute/path'
  })
  expectInvalid((doc) => {
    ;(doc.media as Raw[])[0]!.path = 'projects\\bad.bin'
  })
  expectInvalid((doc) => {
    ;(doc.media as Raw[])[0]!.mimeType = 'not-a-mime'
  })
  expectInvalid((doc) => {
    doc.extra = true
  })
  const empty = createEmptyCanvasDocument()
  assert.equal(empty.autoTitlePending, true)
  empty.viewport.k = Number.NaN
  assert.throws(() => parseCanvasDocument(empty), errorCode('INVALID_CANVAS_DOCUMENT'))
  const cyclic = fixtureDocument()
  const metadata: Record<string, unknown> = {}
  metadata.self = metadata
  cyclic.nodes[0]!.metadata = metadata as unknown as CanvasJsonObject
  assert.throws(() => parseCanvasDocument(cyclic), errorCode('INVALID_CANVAS_DOCUMENT'))
  const dated = fixtureDocument()
  dated.nodes[0]!.metadata = { when: new Date() } as unknown as CanvasJsonObject
  assert.throws(() => parseCanvasDocument(dated), errorCode('INVALID_CANVAS_DOCUMENT'))
  expectInvalid((doc) => {
    doc.sidePanel = { open: 'yes', width: 280 }
  })
  expectInvalid((doc) => {
    doc.agentPanel = { open: false, width: 0 }
  })
  expectInvalid((doc) => {
    doc.chatSessions = ['not-an-object']
  })
})
