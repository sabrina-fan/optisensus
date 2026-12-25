'use client'

import { FormMessage } from '@optisensus/ui'
import { useState } from 'react'
import { MODE_LABELS } from '../../../../../../lib/manuscript-model.ts'
import type { ManuscriptSourceDraft, PunctuationReport } from '../../../../../../lib/manuscript-types.ts'
import type { ManuscriptWorkspaceState } from './use-manuscript-workspace.ts'
import styles from './manuscript.module.css'

const FORMAT_LABELS: Readonly<Record<ManuscriptSourceDraft['format'], string>> = {
  docx: 'DOCX',
  txt: 'TXT',
  md: 'Markdown',
  paste: '粘贴文案',
}

function sourceLabel(source: ManuscriptSourceDraft): string {
  return `${FORMAT_LABELS[source.format]} · ${source.parsedBy === 'browser' ? '浏览器解析' : '粘贴回退'}`
}

function PasteControls({ state }: { state: ManuscriptWorkspaceState }) {
  const [paste, setPaste] = useState('')
  return (
    <div className={styles.pasteBlock}>
      <label className={styles.field} htmlFor="manuscript-paste-input">
        或粘贴本条视频文案（文件损坏、超限或解析失败时回退）
      </label>
      <textarea
        id="manuscript-paste-input"
        className={styles.textarea}
        rows={4}
        value={paste}
        disabled={state.busy}
        data-testid="manuscript-paste-input"
        placeholder="粘贴中文文案，每条最多 4 万字…"
        onChange={(event) => setPaste(event.target.value)}
      />
      <button
        type="button"
        className="os-button os-button--ghost"
        disabled={state.busy}
        data-testid="manuscript-use-paste"
        onClick={() => state.usePaste(paste)}
      >
        使用粘贴文案
      </button>
    </div>
  )
}

function ImportControls({ state }: { state: ManuscriptWorkspaceState }) {
  return (
    <div className={styles.importRow}>
      <label className={styles.field}>
        导入文案文件（DOCX、TXT、MD）
        <input
          type="file"
          accept=".docx,.txt,.md,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          disabled={state.busy}
          data-testid="manuscript-file-input"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (!file) return
            void state.importFile(file)
            event.target.value = ''
          }}
        />
      </label>
      <p className={styles.note}>
        优先在浏览器本地解析 DOCX 正文；损坏、超限或加密文件会明确提示，可随时改用粘贴文案。
      </p>
    </div>
  )
}

function SourcePreview({ source }: { source: ManuscriptSourceDraft }) {
  return (
    <div className={styles.sourceBlock} data-testid="manuscript-source-meta" data-format={source.format}>
      <div className={styles.sourceMeta}>
        <strong data-testid="manuscript-source-name">{source.fileName}</strong>
        <span data-testid="manuscript-source-kind">{sourceLabel(source)}</span>
        <span>共 {source.charCount} 字</span>
        <span>{source.paragraphs.length} 段</span>
        <span>{source.byteSize} 字节</span>
      </div>
      <ol className={styles.paragraphList} data-testid="manuscript-paragraph-list">
        {source.paragraphs.map((paragraph, index) => (
          <li key={`${index}-${paragraph}`} data-testid="manuscript-paragraph" data-index={index}>
            <span className={styles.paragraphIndex}>第 {index + 1} 段</span>
            <span>{paragraph}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function AnalysisStatus({ state }: { state: ManuscriptWorkspaceState }) {
  const { draft } = state
  const modeLabel = draft.mode ? MODE_LABELS[draft.mode] : '待自动匹配'
  const hasEditor = state.documents.editorSeed !== null
  return (
    <div className={styles.analysisRow}>
      <button
        type="button"
        className="os-button os-button--primary"
        disabled={state.busy || !draft.source || !hasEditor}
        data-testid="manuscript-analyze"
        onClick={() => {
          void state.analyze()
        }}
      >
        {state.busy ? '处理中…' : '自动匹配与标点核对'}
      </button>
      <span
        className={styles.modeBadge}
        data-testid="manuscript-align-mode"
        data-mode={draft.mode ?? 'pending'}
      >
        {modeLabel}
      </span>
      {draft.similarity !== null ? (
        <span className={styles.hint} data-testid="manuscript-align-similarity">
          相似度 {(draft.similarity * 100).toFixed(1)}%
        </span>
      ) : null}
      {draft.mode === 'aligned' ? (
        <span className={styles.hint} data-testid="manuscript-correction-count">
          自动校正 {draft.corrections.length} 条
        </span>
      ) : null}
    </div>
  )
}

function PunctuationIssues({ report }: { report: PunctuationReport | null }) {
  if (!report) return null
  if (report.clean) {
    return (
      <p className={styles.okNote} data-testid="manuscript-punctuation-clean">
        中文标点核对通过：未发现英文标点或未配对引号、括号。
      </p>
    )
  }
  return (
    <ul className={styles.issueList} data-testid="manuscript-punctuation-issues">
      {report.issues.map((issue) => (
        <li
          key={`${issue.index}-${issue.kind}`}
          className={styles.issueItem}
          data-testid="manuscript-punctuation-issue"
          data-kind={issue.kind}
          data-index={issue.index}
        >
          {issue.message}
        </li>
      ))}
    </ul>
  )
}

export function ManuscriptImportPanel({ state }: { state: ManuscriptWorkspaceState }) {
  const { draft } = state
  return (
    <section className={styles.panel} data-testid="manuscript-import-panel">
      <div className={styles.panelHead}>
        <div>
          <p className={styles.eyebrow}>第一步 · 导入与校对</p>
          <h2>原稿导入、自动匹配与中文标点核对</h2>
          <p className={styles.note}>
            复用工程剪辑的时间线与识别字幕；自动匹配只校正听到的字词，不会新增文案中没有的文字。
          </p>
        </div>
        <span className={styles.badge}>浏览器解析优先</span>
      </div>
      {state.documents.editorSeed === null ? (
        <p className={styles.warning} data-testid="manuscript-editor-missing">
          缺少工程剪辑时间线与识别字幕：请先在工程剪辑完成初始化并保存初版修订。
        </p>
      ) : null}
      <ImportControls state={state} />
      {draft.importError ? (
        <FormMessage kind="error" testId="manuscript-import-error">
          {draft.importError}
        </FormMessage>
      ) : null}
      <PasteControls state={state} />
      {draft.source ? <SourcePreview source={draft.source} /> : null}
      <AnalysisStatus state={state} />
      <PunctuationIssues report={draft.punctuation} />
    </section>
  )
}
