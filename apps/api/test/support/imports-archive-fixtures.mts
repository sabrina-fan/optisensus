import { createHash } from 'node:crypto'
import { buildZip, symlinkEntry, type ZipEntrySpec } from './imports-zip-builder.mts'

export type ArchiveFixtureOptions = {
  omit?: readonly string[]
  extra?: readonly ZipEntrySpec[]
}

export type IcFixtureOptions = ArchiveFixtureOptions & {
  version?: unknown
  app?: unknown
  fileDigest?: string
  nodeStorageKey?: string
  omitFile?: boolean
  extraNodes?: readonly Record<string, unknown>[]
}

export type CyFixtureOptions = ArchiveFixtureOptions & {
  formatVersion?: unknown
  audio?: string
  audioMember?: boolean
  scenes?: unknown[]
  coverPage?: unknown
  data?: Record<string, unknown>
}

export type JmFixtureOptions = ArchiveFixtureOptions & {
  formatVersion?: unknown
  prefix?: string
  task?: Record<string, unknown>
  omitOutput?: boolean
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export function sha256Hex(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

export function icImageBytes(): Buffer {
  const bytes = Buffer.alloc(36, 0x31)
  PNG_MAGIC.copy(bytes)
  bytes.writeUInt32BE(0x1c001, 8)
  return bytes
}

export function icVideoBytes(): Buffer {
  return Buffer.from('synthetic-ic-video-bytes-0123456789', 'utf8')
}

export function cyAudioBytes(): Buffer {
  return Buffer.from('synthetic-cy-audio-bytes-0123456789', 'utf8')
}

export function cyPageBytes(page: number): Buffer {
  return Buffer.from(`synthetic-cy-page-${page}-bytes`, 'utf8')
}

export function jmVideoBytes(name: string): Buffer {
  return Buffer.from(`synthetic-jm-video-${name}`, 'utf8')
}

export function jmVoiceBytes(): Buffer {
  return Buffer.from('synthetic-jm-voice-bytes', 'utf8')
}

export const IC_IMAGE_PATH = 'projects/ic-project-1/files/image.png'
export const IC_VIDEO_PATH = 'projects/ic-project-1/files/video.mp4'

function icFiles(fileDigest?: string): Record<string, unknown>[] {
  return [
    {
      storageKey: 'image:one',
      path: IC_IMAGE_PATH,
      mimeType: 'image/png',
      bytes: icImageBytes().length,
      sha256: fileDigest ?? sha256Hex(icImageBytes()),
    },
    {
      storageKey: 'video:two',
      path: IC_VIDEO_PATH,
      mimeType: 'video/mp4',
      bytes: icVideoBytes().length,
      sha256: sha256Hex(icVideoBytes()),
    },
  ]
}

type IcManifestOptions = {
  version?: unknown
  app?: unknown
  nodeStorageKey?: string
  fileDigest?: string
  extraNodes?: readonly Record<string, unknown>[]
}

function icNodes(options: IcManifestOptions): Record<string, unknown>[] {
  return [
    {
      id: 'node-image',
      type: 'image',
      title: '参考图片.png',
      position: { x: 10, y: 20 },
      width: 320,
      height: 180,
      metadata: { storageKey: 'image:one', status: 'success' },
    },
    {
      id: 'node-video',
      type: 'video',
      title: '参考片段.mp4',
      position: { x: 400, y: 20 },
      width: 320,
      height: 180,
      metadata: { storageKey: options.nodeStorageKey ?? 'video:two', status: 'success' },
    },
    ...(options.extraNodes ?? []),
  ]
}

export function icManifest(options: IcManifestOptions = {}): Record<string, unknown> {
  return {
    app: options.app ?? 'infinite-canvas',
    version: options.version ?? 3,
    exportedAt: '2026-12-24T01:00:00.000Z',
    projects: [
      {
        project: {
          id: 'ic-project-1',
          title: '历史画布工程',
          createdAt: '2026-12-23T04:51:06.541Z',
          updatedAt: '2026-12-23T04:55:05.536Z',
          viewport: { x: 12, y: -8, k: 1.25 },
          backgroundMode: 'dots',
          showImageInfo: false,
          nodes: icNodes(options),
          connections: [
            { id: 'edge-1', fromNodeId: 'node-image', toNodeId: 'node-video', referenceOrder: 0 },
          ],
          chatSessions: [
            {
              id: 'session-1',
              title: '本地对话',
              codexThreadId: 'local-thread-secret',
              apiKey: 'local-api-key-secret',
            },
          ],
          activeChatId: 'session-1',
          agentConfig: { mode: 'api', autoGenerateMedia: false },
          autoTitlePending: false,
          sidePanel: { open: true, width: 280 },
          agentPanel: { open: false, width: 390 },
        },
        files: icFiles(options.fileDigest),
      },
    ],
  }
}

export function icArchive(options: IcFixtureOptions = {}): Buffer {
  const omitted = new Set(options.omit ?? [])
  const entries: ZipEntrySpec[] = [
    {
      name: 'projects.json',
      data: JSON.stringify(
        icManifest({ ...options, ...(options.fileDigest ? { fileDigest: options.fileDigest } : {}) }),
      ),
    },
  ]
  if (!omitted.has(IC_IMAGE_PATH) && !options.omitFile) {
    entries.push({ name: IC_IMAGE_PATH, data: icImageBytes() })
  }
  if (!omitted.has(IC_VIDEO_PATH) && !options.omitFile) {
    entries.push({ name: IC_VIDEO_PATH, data: icVideoBytes() })
  }
  entries.push(...(options.extra ?? []))
  return buildZip(entries)
}

export function icTraversalArchive(): Buffer {
  return buildZip([
    { name: 'projects.json', data: JSON.stringify(icManifest()) },
    { name: IC_IMAGE_PATH, data: icImageBytes() },
    { name: IC_VIDEO_PATH, data: icVideoBytes() },
    { name: '../escape.txt', data: 'escape' },
  ])
}

export function icSymlinkArchive(): Buffer {
  return buildZip([
    { name: 'projects.json', data: JSON.stringify(icManifest()) },
    { name: IC_IMAGE_PATH, data: icImageBytes() },
    { name: IC_VIDEO_PATH, data: icVideoBytes() },
    symlinkEntry('projects/ic-project-1/files/link.png', '/tmp/outside.png'),
  ])
}

export function icAssetBundleArchive(): Buffer {
  return buildZip([
    { name: 'assets.json', data: JSON.stringify({ app: 'infinite-canvas', version: 1, assets: [] }) },
  ])
}

export function cyData(
  options: { formatVersion?: unknown; audio?: string; scenes?: unknown[]; coverPage?: unknown } = {},
): Record<string, unknown> {
  const data: Record<string, unknown> = {
    title: '历史图书工程',
    width: 1080,
    height: 1920,
    fps: 30,
    frames: 900,
    audio: options.audio ?? 'voice.mp3',
    captions: [{ from: 0, to: 60, text: '第一句旁白。' }],
    scenes: options.scenes ?? [
      {
        id: 'scene-1',
        from: 0,
        to: 60,
        title: '开场',
        text: '第一句旁白。',
        tokens: ['开场'],
        motion: 'type-reveal',
        reason: '问题开场',
        page: 2,
        media: null,
      },
    ],
    palette: { bg: '#f3f0e8', ink: '#183c32', accent: '#d95d39', paper: '#ffffff' },
    variant: 0,
    coverPage: options.coverPage ?? 1,
    category: 'demo',
    clips: [],
  }
  if (options.formatVersion !== undefined) data.formatVersion = options.formatVersion
  return data
}

export function cyFixtureMembers(): ZipEntrySpec[] {
  return [
    { name: 'project/BookFilm.tsx', data: 'export const BookFilm = () => null\n' },
    { name: 'project/index.tsx', data: 'registerRoot(() => null)\n' },
    { name: 'project/public/audio', data: cyAudioBytes() },
    { name: 'project/public/page-1.jpg', data: cyPageBytes(1) },
    { name: 'project/public/page-2.jpg', data: cyPageBytes(2) },
    { name: 'project/render.log', data: 'render C:/Users/demo/AppData/Local/demo-node\n' },
  ]
}

export function cyArchive(options: CyFixtureOptions = {}): Buffer {
  const omitted = new Set(options.omit ?? [])
  const entries: ZipEntrySpec[] = [
    { name: 'project/data.json', data: JSON.stringify(options.data ?? cyData(options)) },
  ]
  for (const member of cyFixtureMembers()) {
    if (!omitted.has(member.name)) entries.push(member)
  }
  if (options.audioMember === false) {
    const filtered = entries.filter((entry) => entry.name !== 'project/public/audio')
    return buildZip([...filtered, ...(options.extra ?? [])])
  }
  entries.push(...(options.extra ?? []))
  return buildZip(entries)
}

export function jmTask(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'a1b2c3d4e5f6',
    name: '历史口播任务',
    created: '2026-12-20 09:00:00',
    updated: '2026-12-24 10:30:00',
    status: 'complete',
    script: '第一段口播文案。',
    speed: 6.3,
    segment_seconds: 30,
    budget: 600,
    assets: {
      person: '人物参考.mp4',
      voice: '音色参考.wav',
      benchmark: '对标视频.mp4',
      scene_image: '场景选款图.png',
    },
    segments: [
      { index: 1, text: '第一段口播文案。', duration: 5, status: 'complete', file: '第01段.mp4', cost: 1 },
      { index: 2, text: '第二段。', duration: 5, status: 'draft', file: null, cost: 0 },
    ],
    spent: 1,
    events: [{ time: '10:00:00', text: '本机路径 /Users/demo/projects/task' }],
    jimeng_account: 'demo-account',
    output: '完整口播视频.mp4',
    finished_file: '/Users/demo/成片/demo_20261224.mp4',
    ...overrides,
  }
}

function jmMembers(): { name: string; data: Buffer }[] {
  return [
    { name: '人物参考.mp4', data: jmVideoBytes('person') },
    { name: '音色参考.wav', data: jmVoiceBytes() },
    { name: '对标视频.mp4', data: jmVideoBytes('benchmark') },
    { name: '场景选款图.png', data: icImageBytes() },
    { name: '第01段.mp4', data: jmVideoBytes('segment-1') },
    { name: '完整口播视频.mp4', data: jmVideoBytes('output') },
  ]
}

function jmTaskOf(options: JmFixtureOptions): Record<string, unknown> {
  const explicit = options.task
  if (explicit !== undefined) return explicit
  const formatVersion = options.formatVersion
  if (formatVersion === undefined) return jmTask()
  return jmTask({ formatVersion })
}

function jmMemberEntries(options: JmFixtureOptions, prefix: string): ZipEntrySpec[] {
  const omitted = new Set(options.omit ?? [])
  const entries: ZipEntrySpec[] = []
  for (const member of jmMembers()) {
    const name = `${prefix}${member.name}`
    if (omitted.has(member.name) || omitted.has(name)) continue
    if (member.name === '完整口播视频.mp4' && options.omitOutput === true) continue
    entries.push({ name, data: member.data })
  }
  return entries
}

export function jmArchive(options: JmFixtureOptions = {}): Buffer {
  const prefix = options.prefix ?? ''
  const entries: ZipEntrySpec[] = [
    { name: `${prefix}task.json`, data: JSON.stringify(jmTaskOf(options)) },
    ...jmMemberEntries(options, prefix),
    ...(options.extra ?? []),
  ]
  return buildZip(entries)
}

export function unsupportedArchive(): Buffer {
  return buildZip([{ name: 'readme.txt', data: 'not a supported project archive' }])
}
