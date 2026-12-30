import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { access, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import { chromiumPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { studioPdf } from '../../api/test/support/book-studio-fixture.mts'
import { seedBookTranscription } from '../../api/test/support/mp-005-l-fixtures.mts'
import type { StudioWebServices } from './support/cy-011-book-studio-flow.mts'
import { closeParts, startEditorRuntime } from './support/editor-web-infra.mts'
import { root } from './support/identity-fixtures.mts'
import { configureWebModelBudget } from './support/model-budget-web-api.mts'
import { permissionPasswords } from './support/permissions-web-fixtures.mts'
import {
  createProject,
  createSessionAccount,
  createWorkspace,
  grantEntitlement,
} from './support/permissions-web-api.mts'
import { freeModelCost, seedFreeCreation } from './support/studio-free-seed.mts'

const CACHE = resolve(root, '.cache/cy-knowledge-visual-1229')
const REAL_DATA = resolve(CACHE, 'data/books')
const SOURCE_PAGE_IMAGE = resolve(CACHE, 'data/source/page-4.jpg')
const REAL_PAGE_PROXY = process.env.CY_KNOWLEDGE_VISUAL_REAL_PAGE_PROXY === '1'
const CAPTURE_DIR = process.env.CY_KNOWLEDGE_VISUAL_DIR ? resolve(process.env.CY_KNOWLEDGE_VISUAL_DIR) : null
const CAPTURE_ONLY = process.env.CY_KNOWLEDGE_VISUAL_CAPTURE_ONLY === '1'
const BASELINE_CAPTURE = process.env.CY_KNOWLEDGE_VISUAL_BASELINE === '1'
const ASSERT_LAYOUT = process.env.CY_KNOWLEDGE_VISUAL_ASSERT_LAYOUT === '1' ? true : !CAPTURE_ONLY
const REQUIRE_REAL_DATA = process.env.CY_KNOWLEDGE_VISUAL_REQUIRE_REAL_DATA === '1'
const ONLY_SCENARIOS = new Set(
  (process.env.CY_KNOWLEDGE_VISUAL_ONLY ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
)

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 820, height: 900 },
  { width: 1440, height: 900 },
] as const
const THEMES = ['light', 'dark'] as const

const REAL_SENTENCES = [
  '从公园入口出发，在第一块路线牌前确定方向，再步行到湖边。',
  '带上饮用水，选择安全的路面。',
] as const
const REAL_SCRIPT = REAL_SENTENCES.join('')

function normalizedRealText(value: string): string {
  return Array.from(value)
    .filter((character) => /[\p{L}\p{N}]/u.test(character))
    .join('')
    .toLowerCase()
}

function realSpeechTimeline() {
  const spans = [
    { beginMs: 0, endMs: 5000 },
    { beginMs: 5000, endMs: 8400 },
  ] as const
  const sentences = REAL_SENTENCES.map((text, index) => {
    const span = spans[index]!
    return {
      index,
      text,
      simplifiedText: text,
      normalizedText: normalizedRealText(text),
      beginMs: span.beginMs,
      endMs: span.endMs,
      timingGap: false,
      timingReason: null,
      words: [
        {
          index: 0,
          text,
          punctuation: '',
          simplifiedText: text,
          simplifiedPunctuation: '',
          normalizedText: normalizedRealText(text),
          beginMs: span.beginMs,
          endMs: span.endMs,
          timingGap: false,
          timingReason: null,
          confidence: 0.99,
        },
      ],
    }
  })
  return {
    schemaVersion: '1.0' as const,
    text: REAL_SENTENCES.join('\n'),
    simplifiedText: REAL_SENTENCES.join('\n'),
    normalizedText: REAL_SENTENCES.map(normalizedRealText).join(''),
    sentences,
    timingGaps: [],
    sentenceCount: sentences.length,
    wordCount: sentences.length,
    gapCount: 0,
    repeatedLinesPreserved: true as const,
  }
}

async function startRealSampleProject(free: ReturnType<typeof freeModelCost>): Promise<StudioWebServices> {
  const runtime = await startEditorRuntime({
    modelCost: free,
    models: true,
    batchLabel: 'cyknowledgevisual',
    apiLabel: 'CY 知识视频视觉样板 API',
    extraEnv: { HYPIT_CHROMIUM_PATH: chromiumPathForTests() },
  })
  try {
    const email = 'cy-knowledge-visual-owner@example.test'
    const account = await createSessionAccount(runtime.api.base, email, 'CY 知识视频样板用户')
    const workspaceId = await createWorkspace(runtime.api.base, email, 'CY 知识视频视觉空间')
    const namespace = await grantEntitlement(runtime.api.base, account.cookie, workspaceId, 'cy')
    const simulator = runtime.modelsSimulator
    assert.ok(simulator, '真实样本文本需要隔离模型模拟器')
    seedBookTranscription(simulator, namespace)
    simulator.setSpeechScenario({ durationPts: 8400, timeline: realSpeechTimeline() })
    await configureWebModelBudget(runtime.api.base, account, {
      workspaceId,
      workbench: 'cy',
      taskKind: 'speech',
      model: 'synthetic-transcription-v1',
      operation: 'speech.transcribe',
    })
    await seedFreeCreation(runtime, namespace, account, workspaceId)
    const project = await createProject(
      runtime.api.base,
      account.cookie,
      workspaceId,
      'cy',
      'CY 知识视频视觉样板项目',
    )
    const allowedOrigins = [
      new URL(runtime.platform.url).origin,
      new URL(runtime.gateway.url).origin,
      new URL(runtime.web.base).origin,
      new URL(simulator.url).origin,
    ]
    let closed = false
    return {
      apiBase: runtime.api.base,
      webBase: runtime.web.base,
      allowedOrigins,
      email,
      password: permissionPasswords.changed,
      workspaceId,
      projectId: project.id,
      platform: runtime.platform,
      close: async () => {
        if (closed) return
        closed = true
        await closeParts(runtime)
      },
    }
  } catch (error) {
    await closeParts(runtime)
    throw error
  }
}

type Scenario = {
  id: string
  anchor?: string | undefined
  openOriginalPage?: boolean | undefined
  openLayoutLightbox?: boolean | undefined
}

const OWNER_SCENARIOS: readonly Scenario[] = [
  { id: 'overview' },
  { id: 'bookshelf', anchor: 'book-studio-shelf-panel' },
  { id: 'draft', anchor: 'book-studio-draft' },
  { id: 'source-page', anchor: 'book-studio-source-page', openOriginalPage: true },
  { id: 'layout-lightbox', openLayoutLightbox: true },
  { id: 'queue', anchor: 'creation-batch' },
  { id: 'cost', anchor: 'creation-free-billing' },
  { id: 'films', anchor: 'book-studio-export' },
  { id: 'failure', anchor: 'creation-run-failure' },
]

const READONLY_SCENARIOS: readonly Scenario[] = [
  { id: 'readonly', anchor: undefined },
  { id: 'readonly-creation', anchor: 'book-studio-creation-panel' },
  { id: 'revoked', anchor: undefined },
]

type VisualScenarioMeta = {
  id: string
  anchor: string | null
  viewport: { width: number; height: number }
  theme: 'light' | 'dark'
  file: string
}

type RequestLedger = Record<string, number>

type Manifest = {
  ticket: 'CY knowledge visual'
  capturedAt: string
  branch: string
  data: {
    source: 'optisensus-archive' | 'synthetic-fallback'
    derivation: string
    provenance: {
      originalBook: string
      originalBookText: string
      archiveBaselineBook: string
      selectedBook: string
      selectedScript: string
      simulated: string[]
    }
    books: number
    pages: number
    files: { name: string; pages: number; sha256: string }[]
  }
  isolated: {
    database: 'temporary PostgreSQL per run'
    storage: 'temporary local storage per run'
    ports: 'loopback ephemeral ports'
    realModelCalls: 0
    externalOriginsBlocked: string[]
  }
  counts: {
    exportsBeforeBatch: number
    failedRuns: number
    batchPostsOnDoubleClick: number
    confirmPostsWhileDisabled: number
    readonlyWrites: number
    modeAndBillingWrites: number
    sourcePageImageGets: number
    sourcePageImageWrites: number
  }
  sourcePage: null | {
    fixture: string
    fixtureSha256: string
    realProxyRenderedSha256?: string
    realProxyRenderedSize?: { width: number; height: number }
    beforeOpenRequests: number
    requestPaths: string[]
    afterCloseImages: number
    afterDraftSwitchImages: number
    afterBookSwitchImages: number
    deniedCodeShown: boolean
    deniedMessageShown: boolean
    afterDeniedImages: number
    manualRetryImages: number
    readonlyOpenImages: number
    afterRevokeImages: number
  }
  layoutPreview: null | {
    comparisonCount: number
    keyboardOpen: boolean
    arrowSwitch: boolean
    escapeReturnFocus: boolean
  }
  state: {
    selectedBook: string
    draftRevision: number
    draftCount: number
    layoutPreviews: number
    approvedLayout: number
    exports: number
    queueItems: number
    failedRuns: number
  }
  requests: RequestLedger
  scenarios: VisualScenarioMeta[]
}

type ImportedBooks = {
  files: { name: string; pages: number; sha256: string }[]
  pages: number
  source: 'optisensus-archive' | 'synthetic-fallback'
  ids: string[]
  longBookId: string
}

const BOOK_FILES = [
  { fileName: 'park.pdf', pagesFile: 'park-pages.json' },
  { fileName: 'CY-10-walk.pdf', pagesFile: 'walk-pages.json' },
  { fileName: 'CY-10-walk.pdf', pagesFile: 'walk-pages.json' },
  { fileName: 'CY-10-walk.pdf', pagesFile: 'walk-pages.json' },
  { fileName: 'CY-10-walk.pdf', pagesFile: 'walk-pages.json' },
] as const

const REAL_PDF_SHA256 = {
  'park.pdf': 'de7b84755c2e00b4789da07db6ec8d9b2e944524ab218a53c56492b59330b729',
  'CY-10-walk.pdf': '529c759cb6ed78be27d885da587ea323dbaf1ede4078d7e363a1ec16aab54e4c',
} as const

const RENAMES = [
  { index: 1, title: '公园散步手册' },
  { index: 2, title: '公园散步手册 · 夜行篇' },
  { index: 3, title: '城市公园漫步的 12 个疗愈练习（2026 修订版）' },
  { index: 4, title: '周末公园散步路线与放松练习指南：从 10 分钟开始恢复专注与睡眠的完整实践手册' },
] as const

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function syntheticWalkPdf() {
  const notes = [
    '行前准备：翻开公园地图，找到最近的入口、饮水点和洗手间，把这些位置标在随身携带的小卡片上。',
    '路线记录：每走到一处岔路口，就记下指示牌上的地名和箭头方向，方便返回时辨认。',
    '沿途观察：湖边的树荫随时间移动，上午和下午可以分别记录一处适合休息的地方。',
    '结伴出行：与同行的人约定集合地点，提前说好如果走散了，大家可以怎样回到入口处。',
    '回程整理：把今天的路线画在笔记本上，比较实际行走时间与原来的计划，给下次出发留一份参考。',
  ].join('\n')
  const bytes = studioPdf([
    '公园散步手册',
    '目录\n规划游览路线、选择休息区、记录散步见闻',
    '前言\n本书仅用于合成图书测试。',
    ['第四节 规划游览路线', REAL_SCRIPT, notes].join('\n'),
    ['第五节 选择休息区', '沿湖岸慢慢走，在树荫下找一处长椅休息，补充饮用水，确认返程路线。', notes].join(
      '\n',
    ),
    [
      '第六节 记录散步见闻',
      '把今天看到的花和树写下来，记一记从入口到湖边走了多久，下一次可以尝试不同的路线。',
      notes,
    ].join('\n'),
  ])
  // 仅在这份合成 PDF 中留空作者，保持交叉引用表的字节偏移。
  const author = /\/Author <[0-9A-F]+>/u.exec(bytes.toString('latin1'))
  assert.ok(author)
  return bytes.fill(32, author.index, author.index + author[0].length)
}

async function bookBytes(spec: (typeof BOOK_FILES)[number]): Promise<{
  bytes: Buffer
  fileName: string
  pages: number
  source: 'optisensus-archive' | 'synthetic-fallback'
  sha256: string
}> {
  const pagesPath = resolve(CACHE, 'data/pages', spec.pagesFile)
  const pdfPath = resolve(REAL_DATA, spec.fileName)
  let raw: { page: number; text: string }[]
  try {
    await Promise.all([access(pagesPath), access(pdfPath)])
    raw = JSON.parse(await readFile(pagesPath, 'utf8')) as { page: number; text: string }[]
  } catch {
    if (REQUIRE_REAL_DATA) {
      throw new Error(`缺少授权原版 PDF 或书页数据：${pdfPath} / ${pagesPath}`)
    }
    const bytes = spec.pagesFile === 'walk-pages.json' ? syntheticWalkPdf() : studioPdf()
    return {
      bytes,
      fileName: spec.fileName,
      pages: 6,
      source: 'synthetic-fallback',
      sha256: sha256(bytes),
    }
  }
  if (spec.pagesFile === 'walk-pages.json') {
    const combined = raw
      .map((entry) => entry.text)
      .join('\n')
      .replace(/\s+/gu, '')
    assert.ok(combined.includes(REAL_SENTENCES[0]), '授权原版书页缺少真实路线样句')
    assert.ok(combined.includes(REAL_SENTENCES[1]), '授权原版书页缺少真实安全路面样句')
  }
  const buffer = await readFile(pdfPath)
  assert.equal(sha256(buffer), REAL_PDF_SHA256[spec.fileName], `授权原版 PDF 哈希不一致：${pdfPath}`)
  return {
    bytes: buffer,
    fileName: spec.fileName,
    pages: raw.length,
    source: 'optisensus-archive',
    sha256: sha256(buffer),
  }
}

function requestSummary(page: Page): RequestLedger {
  const ledger: RequestLedger = {}
  page.on('request', (request) => {
    if (request.method() === 'GET') return
    const path = new URL(request.url()).pathname
      .replace(/[0-9a-f]{16,}/giu, ':id')
      .replace(/\/drafts\/[^/]+/u, '/drafts/:draft')
      .replace(/\/books\/[^/]+/u, '/books/:book')
      .replace(/\/runs\/[^/]+/u, '/runs/:run')
      .replace(/\/batch\/[^/]+/u, '/batch/:batch')
    const key = `${request.method()} ${path}`
    ledger[key] = (ledger[key] ?? 0) + 1
  })
  return ledger
}

export {
  ASSERT_LAYOUT,
  BASELINE_CAPTURE,
  BOOK_FILES,
  CAPTURE_DIR,
  CAPTURE_ONLY,
  ONLY_SCENARIOS,
  OWNER_SCENARIOS,
  READONLY_SCENARIOS,
  REAL_PAGE_PROXY,
  REAL_SCRIPT,
  RENAMES,
  SOURCE_PAGE_IMAGE,
  THEMES,
  VIEWPORTS,
  bookBytes,
  requestSummary,
  sha256,
  startRealSampleProject,
}
export type { ImportedBooks, Manifest, RequestLedger, Scenario, VisualScenarioMeta }
