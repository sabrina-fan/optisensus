import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, type Browser, type Page } from '@playwright/test'
import { chromiumPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { writeQaReport } from './support/qa-cy-evidence.mts'
import { localStackModelLabel, localStackStorageLabel, proxySummary } from './support/qa-cy-local-stack.mts'
import { runQaBookAcceptance } from './support/qa-cy-book-scenario.mts'
import { qaApi, startQaCyServices, type QaCyServices } from './support/qa-cy-web-services.mts'

type BookAudioRecord = {
  versionId: string
  sha256: string
  byteSize: number
  contentType: string
}

type BookExportRecord = {
  id: string
  sha256: string
  srtSha256: string
  zipSha256: string
  filmVersionId: string
  srtVersionId: string
  zipVersionId: string
}

type BookDetail = {
  drafts: {
    id: string
    audio: BookAudioRecord | null
    exports: BookExportRecord[]
  }[]
}

type CreationRunRecordView = {
  id: string
  status: string
  mode: string
  kind: string
  errorCode: string | null
  draftExportId: string | null
  batchId: string | null
  batchIndex: number | null
  model: Record<string, unknown> | null
  billing: Record<string, unknown> | null
  render: Record<string, unknown> | null
}

async function platformVersionFact(
  services: QaCyServices,
  versionId: string,
  expectedSha256: string,
  label: string,
): Promise<Record<string, unknown>> {
  const version = await services.fullStack.platformVersion(versionId, services.namespace, services.userId)
  assert.equal(version.sha256, expectedSha256, `平台版本摘要不一致 ${label}:${versionId}`)
  return {
    label,
    versionId: version.versionId,
    sha256: version.sha256,
    byteSize: version.byteSize,
    contentType: version.contentType,
    retentionClass: version.retentionClass,
  }
}

async function readBookDetail(services: QaCyServices, bookId: string): Promise<BookDetail> {
  const response = await qaApi(
    services,
    'GET',
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/books/${bookId}`,
  )
  assert.equal(response.status, 200, `读取图书详情失败: ${response.text}`)
  return response.body.book as BookDetail
}

async function collectBookPlatformEvidence(
  services: QaCyServices,
  input: {
    label: string
    bookId: string
    draftId: string
    exports: { label: string; exportId: string }[]
  },
): Promise<{ platformVersions: Record<string, unknown>[]; digests: string[] }> {
  const detail = await readBookDetail(services, input.bookId)
  const draft = detail.drafts.find((entry) => entry.id === input.draftId)
  assert.ok(draft, `图书草稿不存在: ${input.draftId}`)
  assert.ok(draft.audio, '图书草稿应保留完整配音来源')
  const platformVersions: Record<string, unknown>[] = []
  const digests = new Set<string>()
  platformVersions.push(
    await platformVersionFact(services, draft.audio.versionId, draft.audio.sha256, `${input.label}:audio`),
  )
  digests.add(draft.audio.sha256)
  for (const item of input.exports) {
    const exported: BookExportRecord | undefined = draft.exports.find((entry) => entry.id === item.exportId)
    assert.ok(exported, `图书导出记录不存在: ${item.exportId}`)
    for (const [kind, versionId, digest] of [
      ['film', exported.filmVersionId, exported.sha256],
      ['srt', exported.srtVersionId, exported.srtSha256],
      ['project', exported.zipVersionId, exported.zipSha256],
    ] as const) {
      platformVersions.push(
        await platformVersionFact(services, versionId, digest, `${input.label}:${item.label}:${kind}`),
      )
      digests.add(digest)
    }
  }
  return { platformVersions, digests: [...digests] }
}

async function collectBookVersionsAndStorage(
  services: QaCyServices,
  result: Record<string, unknown>,
): Promise<{ platformVersions: Record<string, unknown>[]; storage: Record<string, unknown> }> {
  const stepwise = result.stepwise as Record<string, unknown>
  const free = result.free as Record<string, unknown>
  const batch = result.batch as Record<string, unknown>
  const exportIds = batch.exportIds as Record<string, string>
  const stepwiseEvidence = await collectBookPlatformEvidence(services, {
    label: 'stepwise',
    bookId: String(stepwise.bookId),
    draftId: String(stepwise.draftId),
    exports: [
      { label: 'first', exportId: String(stepwise.firstExportId) },
      { label: 'second', exportId: String(stepwise.secondExportId) },
    ],
  })
  const freeEvidence = await collectBookPlatformEvidence(services, {
    label: 'free',
    bookId: String(free.bookId),
    draftId: String(free.draftId),
    exports: [
      { label: 'free', exportId: String(free.exportId) },
      { label: 'batchCompleted', exportId: String(exportIds.completed) },
      { label: 'batchRetried', exportId: String(exportIds.retried) },
    ],
  })
  const digests = [...new Set([...stepwiseEvidence.digests, ...freeEvidence.digests])]
  const storage = await services.fullStack.storageFacts(digests)
  assert.equal(storage.expectedDigestCount, storage.expectedDigestMatched)
  assert.deepEqual(storage.expectedDigestMissing, [])
  return {
    platformVersions: [...stepwiseEvidence.platformVersions, ...freeEvidence.platformVersions],
    storage,
  }
}

function summarizeCreationRuns(runs: readonly CreationRunRecordView[]): Record<string, unknown>[] {
  return runs.map((entry) => ({
    id: entry.id,
    status: entry.status,
    mode: entry.mode,
    kind: entry.kind,
    batchId: entry.batchId,
    batchIndex: entry.batchIndex,
    draftExportId: entry.draftExportId,
    errorCode: entry.errorCode,
  }))
}

async function checkModelLedger(
  services: QaCyServices,
  run: CreationRunRecordView,
  invocation: Record<string, unknown>,
): Promise<void> {
  const response = await qaApi(
    services,
    'GET',
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/usage/summary`,
  )
  assert.equal(response.status, 200)
  const rows = response.body.reservations as Record<string, unknown>[]
  const free = rows.filter((r) => r.model === invocation.modelId)
  assert.deepEqual(
    free
      .toSorted((a, b) => String(a.unit).localeCompare(String(b.unit)))
      .map((r) => [r.unit, r.estimatedAmount, r.settledAmount]),
    [
      ['provider_fee_micros', 2400, 0],
      ['total_tokens', 100, 6],
    ],
  )
  assert.ok(run.billing?.pricingRuleId)
  assert.ok(invocation.providerRequestId)
  for (const entry of free) {
    assert.equal(entry.userId, services.userId)
    assert.equal(entry.pricingRuleId, run.billing.pricingRuleId)
    assert.equal(entry.executionId, invocation.providerRequestId)
    assert.ok(entry.usageId)
    assert.equal(entry.usageId, invocation.usageId)
    assert.equal(entry.status, 'settled', String(entry.unit))
    assert.equal(entry.measuredQuantity, entry.settledAmount)
  }
  assert.ok(rows.some((r) => r.model === 'qacy-asr-synthetic-v1' && r.status === 'settled'))
}

async function collectFreeCreationEvidence(
  services: QaCyServices,
  result: Record<string, unknown>,
): Promise<{ freeCreationRun: Record<string, unknown>; creationRuns: Record<string, unknown>[] }> {
  const free = result.free as Record<string, unknown>
  const catalog = await qaApi(
    services,
    'GET',
    `/v1/workbench/workspaces/${services.workspaceId}/workbenches/cy/books/${String(free.bookId)}/creation`,
  )
  assert.equal(catalog.status, 200, `读取创作目录失败: ${catalog.text}`)
  const runs = (catalog.body.creation as { runs: CreationRunRecordView[] }).runs
  const freeRun = runs.find((entry) => entry.id === String(free.runId))
  assert.ok(freeRun, '创作目录应保留自由创作运行记录')
  const render = freeRun.render ?? {}
  const invocationId = typeof render.invocationId === 'string' ? render.invocationId : ''
  assert.ok(invocationId, '自由创作运行应记录平台模型调用编号')
  const invocation = await services.fullStack.platformInvocation(
    invocationId,
    services.namespace,
    services.userId,
  )
  assert.equal(invocation.status, 'succeeded', '平台模型调用应已完成')
  assert.ok(invocation.usage, '平台模型调用应记录用量')
  assert.ok(render.usage, '自由创作运行应保留模型用量')
  assert.equal(invocation.purpose, 'book.free')
  assert.equal(invocation.modelId, 'synthetic-book-free')
  await checkModelLedger(services, freeRun, invocation)
  return {
    freeCreationRun: {
      id: freeRun.id,
      status: freeRun.status,
      mode: freeRun.mode,
      kind: freeRun.kind,
      draftExportId: freeRun.draftExportId,
      model: freeRun.model,
      billing: freeRun.billing,
      sandbox: render.sandbox,
      invocationId,
      businessUsage: render.usage,
      platformInvocation: {
        invocationId: invocation.invocationId,
        status: invocation.status,
        purpose: invocation.purpose,
        profileKey: invocation.profileKey,
        modelId: invocation.modelId,
        provider: invocation.provider,
        providerRequestId: invocation.providerRequestId,
        parameters: invocation.parameters,
        usage: invocation.usage,
      },
    },
    creationRuns: summarizeCreationRuns(runs),
  }
}

function collectBookRuntimeEvidence(services: QaCyServices): {
  providerCalls: Record<string, unknown>[]
  proxy: Record<string, unknown>
} {
  const providerCalls = services.fullStack.providerLogs.map((entry) => ({
    purpose: entry.purpose,
    modelId: entry.modelId,
    invocationId: entry.invocationId,
    providerRequestId: entry.providerRequestId,
    status: entry.status,
  }))
  assert.ok(providerCalls.some((entry) => entry.purpose === 'speech.transcribe' && entry.status === 200))
  assert.ok(providerCalls.some((entry) => entry.purpose === 'book.free' && entry.status === 200))
  assert.ok(providerCalls.every((entry) => entry.status === 200))
  const proxy = proxySummary(services.fullStack.proxyLogs)
  assert.ok(Number(proxy.storageUploadSessions) >= 4)
  assert.ok(Number(proxy.storageUploadCompletions) >= 4)
  assert.ok(Number(proxy.storageWriteCompletions) >= 10)
  assert.ok(Number(proxy.injectedWriteFailures) >= 1)
  return { providerCalls, proxy }
}

async function collectBookFullStack(
  services: QaCyServices,
  result: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const versions = await collectBookVersionsAndStorage(services, result)
  const creation = await collectFreeCreationEvidence(services, result)
  const runtime = collectBookRuntimeEvidence(services)
  return {
    platformVersions: versions.platformVersions,
    localObjectStore: versions.storage,
    platformProxySummary: runtime.proxy,
    providerCalls: runtime.providerCalls,
    freeCreationRun: creation.freeCreationRun,
    creationRuns: creation.creationRuns,
  }
}

async function withPage(
  services: QaCyServices,
  run: (page: Page, blocked: string[]) => Promise<Record<string, unknown>>,
  reportName: string,
): Promise<void> {
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: chromiumPathForTests(),
      args: ['--autoplay-policy=no-user-gesture-required'],
    })
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1100 },
      ignoreHTTPSErrors: true,
    })
    const page = await context.newPage()
    const blocked: string[] = []
    await blockExternal(page, new URL(services.webBase).origin, blocked, services.allowedOrigins)
    let result: Record<string, unknown>
    try {
      result = await run(page, blocked)
    } finally {
      await context.close()
    }
    assert.deepEqual(blocked, [], '浏览器不得访问本机模拟服务之外的地址')
    const fullStack = await collectBookFullStack(services, result)
    const cleanup = await services.close()
    await writeQaReport(reportName, {
      environment: {
        platform: process.platform,
        node: process.version,
        api: services.apiBase,
        web: services.webBase,
        storage: localStackStorageLabel,
        modelSimulator: localStackModelLabel,
        runtime: '真实本地 tc-agent-runtime（platform API + media worker + 临时 PostgreSQL/Redis）',
        runId: services.fullStack.runId,
        ports: services.fullStack.ports,
      },
      ...result,
      fullStack,
      cleanup,
      blocked,
    })
  } finally {
    await browser?.close().catch(() => undefined)
  }
}

test(
  'QA-CY 图书全链路：分步审批/改稿失效/完整配音/工程包、自由创作无外账号、批量补交与跨机继续编辑',
  { timeout: 1500000 },
  async () => {
    const services = await startQaCyServices('QA-CY 图书全链路')
    try {
      await withPage(
        services,
        async (page, blocked) => {
          const result = await runQaBookAcceptance(page, services)
          return { ...result, blocked }
        },
        'book-report.json',
      )
    } finally {
      await services.close()
    }
  },
)
