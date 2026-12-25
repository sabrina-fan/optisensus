import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium, type Browser, type Page } from '@playwright/test'
import { chromiumPathForTests } from '../../api/test/support/hypit-fixtures.mts'
import { blockExternal } from './support/identity-web-support.mts'
import { writeQaReport } from './support/qa-cy-evidence.mts'
import { localStackModelLabel, localStackStorageLabel, proxySummary } from './support/qa-cy-local-stack.mts'
import { readQaEditorExport } from './support/qa-cy-media-checks.mts'
import { runQaTalkChain } from './support/qa-cy-talk-flow.mts'
import { startQaCyServices, type QaCyServices } from './support/qa-cy-web-services.mts'

async function versionFact(
  services: QaCyServices,
  versionId: string,
  expected: { sha256: string; byteSize?: number | null },
): Promise<Record<string, unknown>> {
  const version = await services.fullStack.platformVersion(versionId, services.namespace, services.userId)
  assert.equal(version.sha256, expected.sha256, `平台版本摘要不一致 ${versionId}`)
  if (expected.byteSize !== undefined && expected.byteSize !== null) {
    assert.equal(version.byteSize, expected.byteSize, `平台版本大小不一致 ${versionId}`)
  }
  return {
    versionId: version.versionId,
    sha256: version.sha256,
    byteSize: version.byteSize,
    contentType: version.contentType,
    retentionClass: version.retentionClass,
  }
}

async function collectTalkPlatformVersions(
  services: QaCyServices,
  result: Record<string, unknown>,
  exportHashes: { zipSha: string; videoSha: string; srtSha: string },
): Promise<Record<string, Record<string, unknown>>> {
  const exported = await readQaEditorExport(services, String(result.projectId), String(result.exportId))
  assert.equal(exported.items.length, 3)
  const platformVersions: Record<string, Record<string, unknown>> = {}
  for (const item of exported.items) {
    assert.ok(item.platformVersionId, `导出项缺少平台版本 ${item.kind}`)
    platformVersions[item.kind] = {
      kind: item.kind,
      ...(await versionFact(services, item.platformVersionId, {
        sha256: item.sha256 ?? '',
        byteSize: item.byteSize,
      })),
    }
  }
  platformVersions.source = await versionFact(services, String(result.sourceVersionId), {
    sha256: String(result.sourceSha256),
  })
  platformVersions.replacement = await versionFact(services, String(result.replacementVersionId), {
    sha256: String(result.replacementSha256),
  })
  assert.equal(platformVersions.video?.sha256, exportHashes.videoSha)
  assert.equal(platformVersions.subtitle?.sha256, exportHashes.srtSha)
  assert.equal(platformVersions.project?.sha256, exportHashes.zipSha)
  return platformVersions
}

async function collectTalkEvidence(
  services: QaCyServices,
  result: Record<string, unknown>,
): Promise<{
  platformVersions: Record<string, Record<string, unknown>>
  storage: Record<string, unknown>
  proxy: Record<string, unknown>
  providerCalls: Record<string, unknown>[]
}> {
  const exportHashes = result.exportHashes as { zipSha: string; videoSha: string; srtSha: string }
  const platformVersions = await collectTalkPlatformVersions(services, result, exportHashes)
  const storage = await services.fullStack.storageFacts([
    String(result.sourceSha256),
    String(result.replacementSha256),
    exportHashes.videoSha,
    exportHashes.srtSha,
    exportHashes.zipSha,
  ])
  assert.equal(storage.expectedDigestCount, storage.expectedDigestMatched)
  assert.deepEqual(storage.expectedDigestMissing, [])
  const proxy = proxySummary(services.fullStack.proxyLogs)
  assert.ok(Number(proxy.storageUploadSessions) >= 2)
  assert.ok(Number(proxy.storageUploadCompletions) >= 2)
  assert.ok(Number(proxy.storageWriteCompletions) >= 3)
  assert.ok(Number(proxy.objectPuts) >= 2)
  const providerCalls = services.fullStack.providerLogs.map((entry) => ({
    purpose: entry.purpose,
    modelId: entry.modelId,
    invocationId: entry.invocationId,
    providerRequestId: entry.providerRequestId,
    status: entry.status,
  }))
  return { platformVersions, storage, proxy, providerCalls }
}

async function runTalk(services: QaCyServices, page: Page, blocked: string[]): Promise<void> {
  const result = await runQaTalkChain(page, services)
  assert.deepEqual(blocked, [], '浏览器不得访问本机模拟服务之外的地址')
  const evidence = await collectTalkEvidence(services, result)
  const cleanup = await services.close()
  await writeQaReport('talk-report.json', {
    environment: {
      platform: process.platform,
      node: process.version,
      api: services.apiBase,
      web: services.webBase,
      storage: localStackStorageLabel,
      speechModel: localStackModelLabel,
      runtime: '真实本地 tc-agent-runtime（platform API + media worker + 临时 PostgreSQL/Redis）',
      runId: services.fullStack.runId,
      ports: services.fullStack.ports,
    },
    ...result,
    platformVersions: evidence.platformVersions,
    localObjectStore: evidence.storage,
    platformProxySummary: evidence.proxy,
    providerCalls: evidence.providerCalls,
    cleanup,
    blocked,
  })
}

test(
  'QA-CY 口播全链路：真实合成原片配稿、重开、双轮工程修订、导出下载与工程重开',
  { timeout: 900000 },
  async () => {
    const services = await startQaCyServices('QA-CY 口播全链路')
    let browser: Browser | undefined
    try {
      browser = await chromium.launch({
        headless: true,
        executablePath: chromiumPathForTests(),
        args: ['--autoplay-policy=no-user-gesture-required'],
      })
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        ignoreHTTPSErrors: true,
      })
      const page = await context.newPage()
      const blocked: string[] = []
      await blockExternal(page, new URL(services.webBase).origin, blocked, services.allowedOrigins)
      try {
        await runTalk(services, page, blocked)
      } finally {
        await context.close()
      }
    } finally {
      await browser?.close().catch(() => undefined)
      await services.close()
    }
  },
)
