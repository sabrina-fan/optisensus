import assert from 'node:assert/strict'
import { test } from 'node:test'
import { studioIdeaActor } from '../lib/cy-attempt.ts'
import { loadSourcePageImage } from '../lib/book-page-client.ts'
import { downloadExport } from '../lib/book-studio-download.ts'
import type { StudioExport } from '../lib/book-studio-client.ts'
import { readGalleryTask } from '../lib/gallery-client.ts'
import { taskValue } from './support/gallery-responses.mts'
import {
  billingSummary,
  buildCreationRequest,
  confirmationBodyOf,
  modeNameOf,
  sandboxEvidenceLines,
  type CreationFormValues,
} from '../app/workbench/[workbench]/projects/[projectId]/books/studio-creation-model.ts'
import type { CreationFreeMeta } from '../lib/book-studio-creation-client.ts'

test('CY-011 图书引用图鉴任务时回读绑定项，撤权后不返回旧任务', async (t) => {
  const replies = [
    Response.json({ status: 'ok', task: taskValue() }),
    Response.json({ code: 'PROJECT_FORBIDDEN' }, { status: 403 }),
  ]
  t.mock.method(globalThis, 'fetch', async () => replies.shift())
  const read = () => readGalleryTask('/gallery/projects/p', 'gts-1')
  const first = await read()
  assert.equal(first.ok, true)
  assert.equal(first.data.items.length, 3)
  const denied = await read()
  assert.equal(denied.ok, false)
  assert.equal(denied.code, 'PROJECT_FORBIDDEN')
})

test('CY-016 离开页面取消图书回读，迟到的结果不能继续请求文件', async (t) => {
  const controller = new AbortController()
  const scope = { base: '/books', bookId: 'book', draftId: 'draft' }
  const entry: StudioExport = {
    id: 'export',
    file: 'film.mp4',
    srt: 'film.srt',
    project: 'film.zip',
    source: 'voice',
    created: '2026-12-30',
    revision: 1,
    sha256: 'a'.repeat(64),
    motionCheck: { unique: 1, scenes: 1, palette: 1 },
    filmVersionId: 'v1',
    srtVersionId: 'v2',
    zipVersionId: 'v3',
    duration: 1,
    frames: 30,
    width: 320,
    height: 180,
    fps: 30,
    playbackUrl: '/media/film',
    srtUrl: null,
    projectUrl: null,
  }
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(url)
    controller.abort()
    assert.equal(init.signal?.aborted, true)
    const drafts = [{ id: 'draft', exports: [entry] }]
    return Response.json({ book: { id: 'book', pages: [], ideas: [], drafts } })
  })
  const download = () => downloadExport(scope, entry, 'film', 'account', controller.signal)
  await assert.rejects(download(), { name: 'AbortError' })
  await assert.rejects(download(), { name: 'AbortError' })
  assert.deepEqual(requests, ['/books/book'])
})

function valuesOf(patch: Partial<CreationFormValues>): CreationFormValues {
  return {
    mode: 'smart',
    styleIds: [],
    sourceExportId: '',
    brief: '',
    profileKey: '',
    ...patch,
  }
}

const EVIDENCE_META: CreationFreeMeta = {
  model: {
    profileKey: 'free-default',
    purpose: 'book.free',
    displayName: '合成模型',
    provider: 'http',
    modelId: 'synthetic-book-free',
    configVersion: 1,
    capabilities: ['book.free'],
    available: true,
    unavailableReason: null,
    authorization: { state: 'authorized', authorized: true, expiresAt: null },
  },
  billing: {
    taskKind: 'book_free',
    operation: 'book.free',
    model: 'synthetic-book-free',
    pricingRuleId: 'rule-1',
    pricingRuleVersion: 1,
    terms: [
      {
        unit: 'provider_fee_micros',
        estimateAmount: 2400,
        multiplierNumerator: 1,
        multiplierDenominator: 1,
      },
    ],
    description: '定价规则 v1',
    digest: 'a'.repeat(64),
  },
  confirmation: { id: 'c1', digest: 'd1', confirmedAt: '2026-12-24T00:00:00.000Z' },
  ast: { fingerprint: 'f'.repeat(64), nodes: 12, exports: ['Creative', 'CaptionArt'] },
  sandbox: {
    sandboxProfile: 'free-offline',
    frames: 252,
    blockedRequests: 0,
    scratchCleaned: true,
    publishableFiles: 0,
  },
}

test('CY-012 Web 创作表单模型：五种模式请求、1～30 款风格与自由创作确认摘要', () => {
  assert.equal(buildCreationRequest(valuesOf({ mode: 'smart' }), 30).ok, true)
  assert.equal(buildCreationRequest(valuesOf({ mode: 'random' }), 30).ok, true)
  const pickEmpty = buildCreationRequest(valuesOf({ mode: 'pick' }), 30)
  assert.equal(pickEmpty.ok, false)
  const pickOver = buildCreationRequest(
    valuesOf({ mode: 'pick', styleIds: Array.from({ length: 31 }, (_, i) => `STY-${i}`) }),
    30,
  )
  assert.equal(pickOver.ok, false)
  const pickMax = buildCreationRequest(
    valuesOf({ mode: 'pick', styleIds: Array.from({ length: 30 }, (_, i) => `STY-${i}`) }),
    30,
  )
  assert.deepEqual(pickMax, {
    ok: true,
    request: { mode: 'pick', styleIds: Array.from({ length: 30 }, (_, i) => `STY-${i}`) },
  })
  assert.equal(buildCreationRequest(valuesOf({ mode: 'follow' }), 30).ok, false)
  assert.deepEqual(buildCreationRequest(valuesOf({ mode: 'follow', sourceExportId: 'exp-1' }), 30), {
    ok: true,
    request: { mode: 'follow', sourceExportId: 'exp-1' },
  })
  assert.equal(buildCreationRequest(valuesOf({ mode: 'free', brief: '   ', profileKey: 'p' }), 30).ok, false)
  assert.equal(
    buildCreationRequest(valuesOf({ mode: 'free', brief: '字'.repeat(501), profileKey: 'p' }), 30).ok,
    false,
  )
  assert.equal(
    buildCreationRequest(valuesOf({ mode: 'free', brief: '字'.repeat(500), profileKey: 'p' }), 30).ok,
    true,
  )
  assert.equal(buildCreationRequest(valuesOf({ mode: 'free', brief: '画面', profileKey: '' }), 30).ok, false)
  const freeOk = buildCreationRequest(valuesOf({ mode: 'free', brief: ' 画面 ', profileKey: 'p' }), 30)
  assert.deepEqual(freeOk, { ok: true, request: { mode: 'free', brief: ' 画面 ', profileKey: 'p' } })
  assert.equal(modeNameOf('follow'), '爆款延续')
  assert.deepEqual(confirmationBodyOf(null), null)
  assert.deepEqual(confirmationBodyOf({ id: 'c1', digest: 'd1', confirmedAt: null }), {
    confirmationId: 'c1',
    billingDigest: 'd1',
    confirmed: true,
  })
})

test('CY-012 Web 创作摘要：展示模型、计费、AST 指纹与沙箱清理证据', () => {
  const lines = sandboxEvidenceLines(EVIDENCE_META)
  const joined = lines.join('\n')
  assert.match(joined, /synthetic-book-free/u)
  assert.match(joined, /计费摘要值/u)
  assert.match(joined, /AST：Creative \/ CaptionArt/u)
  assert.match(joined, /临时目录已清理 true/u)
  assert.match(joined, /可发布文件 0/u)
  assert.equal(billingSummary(undefined), '未提供计费条件')
  assert.equal(
    billingSummary({
      taskKind: 'book_free',
      operation: 'book.free',
      model: 'm',
      pricingRuleId: null,
      pricingRuleVersion: null,
      terms: [],
      description: '无规则描述',
      digest: 'd',
    }),
    '无规则描述',
  )
})

test('CY-012 预检摘要区分预留额和实际结算倍率', () => {
  const quote = {
    taskKind: 'model_invocation',
    operation: 'book.free',
    model: 'synthetic',
    pricingRuleId: 'general',
    pricingRuleVersion: 1,
    digest: 'a'.repeat(64),
    description: '通用定价规则',
    terms: [{ unit: 'compute_ms', estimateAmount: 99, multiplierNumerator: 7, multiplierDenominator: 1 }],
  }
  assert.match(billingSummary(quote), /预留 99.*实际用量 × 7\/1/u)
  assert.equal(
    billingSummary({
      ...quote,
      status: 'priced',
      terms: [{ unit: 'audio_ms', estimateAmount: 6000, multiplierNumerator: 1, multiplierDenominator: 1 }],
    }),
    '音频时长（毫秒）：按预估 6000 预留，按实际用量结算',
  )
  const allowed = { ...quote, status: 'unmetered' as const, description: '不预留、不扣减预算' }
  assert.equal(billingSummary(allowed), allowed.description)
})

test('CY-010 原页读取保留图片和错误信息', async (t) => {
  const responses = [
    new Response('page', { headers: { 'content-type': 'image/png' } }),
    Response.json({ code: 'PAGE_MISSING', message: '没有原页' }, { status: 404 }),
  ]
  const paths: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    paths.push(url)
    return responses.shift()
  })
  const load = () => loadSourcePageImage('/books', 'a/b', 3, new AbortController().signal)
  const result = await load()
  assert.equal(result.kind, 'ready')
  assert.equal(await result.blob.text(), 'page')
  assert.equal(paths[0], '/books/a%2Fb/pages/3/image')
  assert.deepEqual(await load(), { kind: 'error', message: 'PAGE_MISSING（HTTP 404）：没有原页' })
})

test('CY-011 选稿前拒绝没有账号的会话', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ user: {} }))
  await assert.rejects(studioIdeaActor(), /重新登录/)
})
