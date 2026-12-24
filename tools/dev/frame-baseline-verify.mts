import { contractFiles } from './contract-files.mts'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runFrameChecks } from '../frame-baseline/frame-checks.mts'
import { RECEIPT_TABLES, runReceiptChecks } from '../frame-baseline/receipt-checks.mts'
import { FRAME_PROBE_FIXTURES as F } from '../frame-baseline/fixtures.mts'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const observationsCsvPath = resolve(repoRoot, '.scratch/cy-007-frame/frame-observations.csv')
const archiveScriptPath = resolve(repoRoot, 'references/CY-Studio/app/web/task-codex.js')

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function receiptGapTable(
  gaps010: { id: string; title: string; present: boolean; detail: string; forensicLocation: string }[],
  gaps020: { id: string; present: boolean }[],
) {
  const lines = ['| ID | 缺口 | 0.1.0 | 0.2.0 草案 | 说明 | 取证位置 |', '|---|---|---|---|---|---|']
  for (const g of gaps010) {
    const g2 = gaps020.find((x) => x.id === g.id)
    lines.push(
      `| ${g.id} | ${g.title} | ${g.present} | ${g2?.present ?? '未知'} | ${g.detail} | ${g.forensicLocation} |`,
    )
  }
  return lines
}

function frameBoundarySection(s: ReturnType<typeof runFrameChecks>['seek709Evidence']): string[] {
  return [
    '## 02 非零起点 709 / 650 双时钟与两套证据',
    `- 原始源请求 709 ms（归零 209 ms）命中帧 ${s.normalizedRequestHit}；播放器回读 0.65 s = 源 PTS 650 ms（归零 150 ms）命中帧 ${s.playerReadbackHitRaw}（归零轴 ${s.playerReadbackHitNormalized}）。`,
    `- 判定：${s.seek709Judgment}，烧录帧标签 ${s.seek709BurnedLabel}。${s.warning}。`,
    `- 独立烧录帧号：${s.burnInEvidence.independentBurnedNumber}`,
    `- 方向：${s.burnInEvidence.orientation}`,
    `- 起点/PTS/编辑列表：${s.burnInEvidence.editListAndStart}`,
    `- 代理映射：${s.burnInEvidence.proxyMapping}`,
    `- 原版附件证据：请求 ${s.burnInEvidence.originalAttachmentEvidence.requestedSeconds} s、回读 ${s.burnInEvidence.originalAttachmentEvidence.readbackSeconds} s、保存 ${s.burnInEvidence.originalAttachmentEvidence.savedSeconds} s，标签「${s.burnInEvidence.originalAttachmentEvidence.label}」，JPEG sha256 ${s.burnInEvidence.originalAttachmentEvidence.jpegSha256}`,
  ]
}

function toMarkdown(report: ReturnType<typeof buildReport>): string {
  const r = report.receipts
  const f = report.frames
  const t = RECEIPT_TABLES
  const lines = [
    '# FRAME-01 离线核验报告（合成数据 · 静态契约 + 独立帧表，非运行时联调）',
    '',
    `总体结果 ${report.summary.ok ? '通过' : '失败'}，原版脚本摘要匹配 ${report.provenance.scriptSha256InRepoMatchesArchive}，帧观测 CSV 摘要匹配 ${report.provenance.frameObservationsCsvSha256InRepoMatchesArchive}。`,
    `核验用例：${report.summary.passCount}/${report.summary.totalCount} 通过。`,
    '',
    '## 01 契约版本与摘要',
    `- 0.1.0：version=${r.contract010.version}，byteIdentical=${r.contract010.byteIdentical}，SHA-256=\`${r.contract010.sha256}\`，与固定基线一致=${r.matchesExpectedV010Sha256}，requestVersions=${JSON.stringify(r.contract010.requestVersions)}，差异=${JSON.stringify(r.contract010.differences)}`,
    `- 0.2.0（离线草案对照）：version=${r.contract020.version}，byteIdentical=${r.contract020.byteIdentical}，SHA-256=\`${r.contract020.sha256}\`，差异=${JSON.stringify(r.contract020.differences)}`,
    '',
    '## 01 回执表',
    '| 接口/分支 | 请求规则 | 成功 HTTP | 成功回执 | 状态含义 | 错误 HTTP | 可重试 | 缺口 |',
    '|---|---|---|---|---|---|---|---|',
    ...t.receipt.map(
      (x) =>
        `| ${x.api} | ${x.requestRule} | ${x.successHttp} | ${x.successBody} | ${x.statusMeaning} | ${x.errorHttp} | ${x.retryableCodes} | ${x.gaps} |`,
    ),
    '',
    '## 01 请求与错误表',
    ...t.request.map(
      (x) =>
        `- \`${x.api}\`：必填 ${x.requiredFields.join('、')}；规则 ${x.conditionalRule}；鉴权/头 ${x.authAndHeaders}；拒绝 ${x.rejected.join('、')}；CY 注：${x.cyNotes}`,
    ),
    '',
    ...t.error.map(
      (e) => `- HTTP ${e.httpStatus} \`${e.code}\` retryable=${e.retryable}：${e.action}（来源 ${e.source}）`,
    ),
    '',
    '## 01 缺口清单（present=true 为当前版本仍存在）',
    ...receiptGapTable(r.gaps010, r.gaps020),
    '',
    '## 02 41 点独立帧表复核',
    `- 首组 21 点：按请求命中 ${f.observations41.group1.byRequestHit}/${f.observations41.group1.count}；回读存在 ${f.observations41.group1.playerReadbackPresent}（缺项不倒推）`,
    `- 补测 20 点：按回读命中 ${f.observations41.group2.byPlayerReadbackHit}/${f.observations41.group2.count}，按请求命中 ${f.observations41.group2.byRequestHit}/${f.observations41.group2.count}，按保存秒数命中 ${f.observations41.group2.bySavedSecondsHit}/${f.observations41.group2.count}`,
    `- CSV 字面秒精度差异（单列，不互相覆盖）：${JSON.stringify(f.observations41.csvLiteralPrecisionDifferences)}`,
    '',
    '| 观测文件 | 组 | 请求秒(精确请求) | 回读秒 | 保存秒 | 记录帧(请/回/存) | 重算帧(请/回/存) | 实截图帧 | JPEG SHA-256 前 12 位 |',
    '|---|---|---|---|---|---|---|---|---|',
    ...f.observations41.rows.map(
      (o) =>
        `| ${o.observationFile} | ${o.group} | ${o.requestSeconds}${o.exactRequestSeconds !== o.requestSeconds ? `（${o.exactRequestSeconds}）` : ''} | ${o.playerReadbackSeconds ?? '未记录'} | ${o.savedSeconds} | ${o.recordedFrames.byRequest ?? '—'}/${o.recordedFrames.byPlayerReadback ?? '—'}/${o.recordedFrames.bySavedSeconds ?? '—'} | ${o.recomputedFrames.byRequest ?? '—'}/${o.recomputedFrames.byPlayerReadback ?? '—'}/${o.recomputedFrames.bySavedSeconds ?? '—'} | ${o.burnedFrame} | ${o.jpegSha256.slice(0, 12)} |`,
    ),
    '',
    ...frameBoundarySection(report.frames.seek709Evidence),
    '',
    '## 离线对照模板（真实逐单由 11 / QA-FRAME 补齐）',
    '```json',
    JSON.stringify(r.offlineTemplate, null, 2),
    '```',
    '',
  ]
  return lines.join('\n')
}

function readProviderFiles(providerPlatformDir: string) {
  const v1 = contractFiles(providerPlatformDir, 'mp-003')
  const v2 = contractFiles(providerPlatformDir, 'mp-003-v2')
  return {
    localV1: readFileSync(v1.path),
    providerV1: readFileSync(v1.provider),
    pinV1: v1.pin,
    localV2: readFileSync(v2.path),
    providerV2: readFileSync(v2.provider),
    pinV2: v2.pin,
  }
}

function buildReport(providerPlatformDir: string) {
  const files = readProviderFiles(providerPlatformDir)
  const receipts = runReceiptChecks(files)
  const csvBytes = readFileSync(observationsCsvPath)
  const frames = runFrameChecks(csvBytes.toString('utf8'))
  const allCases = [...receipts.cases, ...frames.cases]
  const passCount = allCases.filter((c) => c.pass).length
  const scriptSha256InRepoMatchesArchive =
    sha256Hex(readFileSync(archiveScriptPath)) === F.provenance.scriptSha256
  const frameObservationsCsvSha256 = sha256Hex(csvBytes)
  const frameObservationsCsvSha256InRepoMatchesArchive =
    frameObservationsCsvSha256 === F.provenance.frameObservationsCsvSha256
  const ok =
    scriptSha256InRepoMatchesArchive &&
    frameObservationsCsvSha256InRepoMatchesArchive &&
    passCount === allCases.length &&
    receipts.matchesExpectedV010Sha256 &&
    receipts.contract010.differences.length === 0 &&
    receipts.contract020.differences.length === 0
  return {
    ticket: 'FRAME-01',
    scope: 'CY-007/01 + CY-007/02 离线核验（合成数据、静态契约与独立时间表；非回放、非运行时、非跨机联调）',
    provenance: {
      ...F.provenance,
      scriptSha256InRepoMatchesArchive,
      frameObservationsCsvSha256,
      frameObservationsCsvSha256InRepoMatchesArchive,
      openapi010Sha256: sha256Hex(files.localV1),
    },
    receipts,
    frames,
    summary: { ok, passCount, totalCount: allCases.length },
  }
}

function parseArgs(argv: string[]) {
  const options: { outDir?: string; providerDir?: string } = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg !== '--out' && arg !== '--provider-platform') throw new Error(`未知参数 ${arg}`)
    const value = argv[i + 1]
    if (!value || value.startsWith('-')) throw new Error(`${arg} 缺少参数值`)
    if (arg === '--out') options.outDir = value
    else options.providerDir = value
    i++
  }
  return options
}

function main() {
  let options: ReturnType<typeof parseArgs>
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
    return
  }
  const outDir =
    options.outDir !== undefined ? resolve(options.outDir) : resolve(repoRoot, '.cache/frame-baseline')
  const providerDir =
    options.providerDir !== undefined
      ? resolve(options.providerDir)
      : resolve(repoRoot, '../tc-agent-runtime/platform')
  const report = buildReport(providerDir)
  mkdirSync(outDir, { recursive: true })
  writeFileSync(resolve(outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  writeFileSync(resolve(outDir, 'report.md'), toMarkdown(report))
  console.log(
    JSON.stringify(
      { ...report.summary, outDir, contract010Sha256: report.receipts.contract010.sha256 },
      null,
      2,
    ),
  )
  if (!report.summary.ok) process.exitCode = 1
}

if (import.meta.main) main()
