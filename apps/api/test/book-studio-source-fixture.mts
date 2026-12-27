import { rhythmFromScenes } from '../src/books/creation.ts'
import type { StudioDraft, StudioLock, StudioScene } from '../src/books/studio.ts'

export const SOURCE_LOCK: StudioLock = {
  scriptHash: 'a'.repeat(64),
  audioHash: 'b'.repeat(64),
  audio: 'av-source',
  duration: 8.4,
  frames: 252,
  fps: 30,
  captions: [
    { from: 0, to: 180, text: '今天天气很好。' },
    { from: 180, to: 252, text: '今天天气很好。' },
  ],
  match: 1,
  revision: 2,
  created: '2026-12-24T00:00:00.000Z',
}

const SOURCE_SCENES: StudioScene[] = [
  {
    id: 'scene-1',
    from: 0,
    to: 180,
    title: '今天天气很好',
    text: '今天天气很好。',
    tokens: ['今天天气很好'],
    motion: 'type-reveal',
    reason: '开场逐字揭示主题',
    page: 4,
    media: null,
  },
  {
    id: 'scene-2',
    from: 180,
    to: 252,
    title: '今天天气很好',
    text: '今天天气很好。',
    tokens: ['今天天气很好'],
    motion: 'book-close',
    reason: '结尾收束到书本',
    page: 5,
    media: null,
  },
]

function sourceCreationOf(): { creation: NonNullable<StudioDraft['exports'][number]['creation']> } {
  return {
    creation: {
      runId: 'run-source',
      mode: 'smart',
      styleId: 'STY-07',
      styleName: '深色知识长文',
      layout: 1,
      layoutName: '深色知识排版',
      reason: '历史匹配',
      seed: 'seed-source',
      rhythm: rhythmFromScenes(SOURCE_SCENES, 252, 30),
      summary: {
        title: '历史合成书',
        styleId: 'STY-07',
        styleName: '深色知识长文',
        layout: 1,
        layoutName: '深色知识排版',
        scenes: 2,
        frames: 252,
        duration: 8.4,
        fps: 30,
        sha256: 'c'.repeat(64),
      },
    },
  }
}

function sourceExportOf(exportId: string, withCreation: boolean): StudioDraft['exports'][number] {
  return {
    id: exportId,
    file: 'film.mp4',
    srt: 'film.srt',
    source: 'av-source',
    project: 'project.zip',
    created: '2026-12-24T00:00:00.000Z',
    revision: 2,
    sha256: 'c'.repeat(64),
    motionCheck: { unique: 2, scenes: 2, palette: 1 },
    filmVersionId: 'film-version',
    srtVersionId: 'srt-version',
    zipVersionId: 'zip-version',
    srtSha256: 'd'.repeat(64),
    zipSha256: 'e'.repeat(64),
    duration: 8.4,
    frames: 252,
    width: 1080,
    height: 1920,
    fps: 30,
    ...(withCreation ? sourceCreationOf() : {}),
  }
}

export function draftWithSource(exportId = 'hist-1', withCreation = true): StudioDraft {
  return {
    id: '0123456789abcdef',
    ideaId: 'fedcba9876543210',
    title: '历史合成书',
    category: 'pages',
    script: '今天天气很好。今天天气很好。',
    pageRefs: [4, 5],
    referenceIds: [],
    adaptation: '合成',
    tags: [],
    generator: '本地',
    date: '2026-12-24',
    created: '2026-12-24T00:00:00.000Z',
    revision: 2,
    stage: 'done',
    audio: {
      id: 'audio-1',
      versionId: 'av-source',
      sha256: 'b'.repeat(64),
      byteSize: 100,
      contentType: 'audio/wav',
      fileName: 'source.wav',
      duration: 8.4,
      created: '2026-12-24T00:00:00.000Z',
    },
    locked: SOURCE_LOCK,
    layoutVersion: 'layout-1',
    scenes: SOURCE_SCENES,
    layouts: [],
    approved: null,
    exports: [sourceExportOf(exportId, withCreation)],
    styleIds: [],
    referenceVideo: null,
    alignmentNotice: null,
  }
}
