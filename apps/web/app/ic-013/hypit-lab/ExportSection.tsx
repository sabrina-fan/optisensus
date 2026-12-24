'use client'

import type { ExportPreview } from './export-preview.ts'
import { LICENSE_NOTICE } from './hypit-license.ts'
import type { CompileState, ExportState } from './use-compile-lab.ts'
import styles from './HypitLab.module.css'

type ExportDiagnostic = { code: string; message: string }

function ExportFailureView({ diagnostic }: { diagnostic: ExportDiagnostic | undefined }) {
  return (
    <div
      className={`${styles.result} ${styles.resultFail}`}
      data-testid="hypit-export-result"
      data-state="failed"
      data-code={diagnostic?.code ?? 'EXPORT_FAILED'}
    >
      <strong>导出清单失败：{diagnostic?.code ?? 'EXPORT_FAILED'}</strong>
      <p>{diagnostic?.message ?? '未知错误'}</p>
    </div>
  )
}

function ExportManifestView({
  manifest,
  downloadName,
}: {
  manifest: ExportPreview
  downloadName: string | undefined
}) {
  return (
    <div
      className={`${styles.result} ${styles.resultOk}`}
      data-testid="hypit-export-result"
      data-state="ok"
      data-format={manifest.format}
      data-scenario={manifest.scenario}
      data-files={manifest.project.length}
      data-download={downloadName ?? ''}
      data-compatibility={manifest.tool.compatibility}
      data-internal-only={String(manifest.tool.internalUseOnly)}
      data-output-published={String(manifest.output.publishedInBrowser)}
    >
      <strong>
        已生成并下载 {downloadName}：{manifest.project.length} 个项目源文件
      </strong>
      <p className={styles.monoSmall}>
        {manifest.format} · {manifest.tool.compatibility} · targets {manifest.targets.join(', ')} ·{' '}
        {manifest.output.path} 由 {manifest.output.producedBy} 生成
      </p>
      <ul className={styles.fileList}>
        {manifest.project.map((entry) => (
          <li
            key={entry.path}
            data-testid="hypit-export-file"
            data-path={entry.path}
            data-bytes={entry.bytes}
            data-sha256={entry.sha256}
          >
            <span className={styles.monoSmall}>{entry.path}</span>
            <span className={styles.monoSmall}>{entry.bytes} B</span>
            <span className={styles.monoSmall}>{entry.sha256.slice(0, 24)}…</span>
          </li>
        ))}
      </ul>
      <p className={styles.hint}>{LICENSE_NOTICE}</p>
      <p className={styles.hint}>
        浏览器预览清单不包含 output/final.mp4；完整 hypit.export@1 ZIP（含成片与 manifest.json）由 API/CLI
        引擎打包并通过读取校验。
      </p>
    </div>
  )
}

function ExportResultView({ exportState }: { exportState: ExportState }) {
  if (exportState.status === 'idle') {
    return (
      <p className={styles.muted} data-testid="hypit-export-result" data-state="idle">
        通过编译与槽位门禁后可计算项目源摘要并下载清单预览 JSON。
      </p>
    )
  }
  if (exportState.status === 'loading') {
    return (
      <p className={styles.muted} data-testid="hypit-export-result" data-state="loading">
        正在计算合成项目源文件 SHA-256…
      </p>
    )
  }
  if (exportState.status === 'failed') return <ExportFailureView diagnostic={exportState.diagnostic} />
  const manifest = exportState.manifest
  if (manifest === undefined) return null
  return <ExportManifestView manifest={manifest} downloadName={exportState.downloadName} />
}

export function ExportSection({
  state,
  exportState,
  onExport,
}: {
  state: CompileState
  exportState: ExportState
  onExport: () => void
}) {
  const ready = state.status === 'ready'
  const busy = exportState.status === 'loading'
  return (
    <section className={styles.panel} data-testid="hypit-export-panel">
      <div className={styles.panelHeader}>
        <div>
          <h2>5 · 导出清单预览</h2>
          <p className={styles.hint}>
            浏览器计算合成项目源文件的字节数与 SHA-256 并下载清单预览 JSON；完整成片导出与许可声明由 API/CLI
            引擎在 Linux 生成。
          </p>
        </div>
        <button
          className={styles.primaryButton}
          type="button"
          data-testid="hypit-export"
          disabled={!ready || busy}
          onClick={onExport}
        >
          计算摘要并下载清单预览
        </button>
      </div>
      <ExportResultView exportState={exportState} />
    </section>
  )
}
