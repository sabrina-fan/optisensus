'use client'

import { useState } from 'react'
import {
  AST_PREVIEW_SAMPLES,
  SAFE_FRAGMENT,
  astSampleById,
  checkAstPreview,
  type AstPreviewCheck,
} from './ast-preview.ts'
import styles from './AstGuardSection.module.css'
import sharedStyles from './RenderLab.module.css'

function AstResult({ result }: { result: AstPreviewCheck }) {
  const passed = Object.values(result.checks).filter(Boolean).length
  return (
    <div
      className={`${sharedStyles.result} ${result.ok ? sharedStyles.resultOk : sharedStyles.resultFail}`}
      data-testid="render-ast-result"
      data-state={result.status}
      data-code={result.code}
      data-detail={result.detail}
      data-bytes={String(result.bytes)}
    >
      <p>
        <strong>{result.ok ? '浏览器示意通过' : '浏览器示意拒绝'}</strong> · {result.code} · {result.detail} ·{' '}
        {result.bytes} bytes
      </p>
      <p>{result.message}</p>
      <p className={sharedStyles.monoSmall}>
        {passed}/{Object.keys(result.checks).length} 项规则标记：
        {Object.entries(result.checks)
          .map(([key, value]) => `${key}=${String(value)}`)
          .join(' ')}
      </p>
      <p className={sharedStyles.hint}>
        权威判定由 API 的 @babel/parser AST 白名单完成（POST
        /render-sandbox/ast-check）；本页为无外联的浏览器示意。
      </p>
    </div>
  )
}

function SampleButtons({ onPick }: { onPick: (id: string) => void }) {
  return (
    <div className={styles.sampleRow} role="group" aria-label="AST 样例">
      {AST_PREVIEW_SAMPLES.map((sample) => (
        <button
          key={sample.id}
          type="button"
          className={sharedStyles.secondaryButton}
          data-testid={`render-ast-sample-${sample.id}`}
          onClick={() => onPick(sample.id)}
        >
          {sample.label}
        </button>
      ))}
    </div>
  )
}

export function AstGuardSection() {
  const [source, setSource] = useState(SAFE_FRAGMENT)
  const [result, setResult] = useState(() => checkAstPreview(SAFE_FRAGMENT))
  const applySource = (value: string) => {
    setSource(value)
    setResult(checkAstPreview(value))
  }
  const pickSample = (id: string) => {
    const sample = astSampleById(id)
    if (sample !== undefined) applySource(sample.source)
  }
  return (
    <section tabIndex={-1} id="ast" className={sharedStyles.panel} data-testid="render-ast-section">
      <div className={sharedStyles.panelHeader}>
        <div>
          <h2>片段 AST / 路径 / 外联白名单拒绝</h2>
          <p className={sharedStyles.hint}>
            仅允许固定导入前缀、具名导出 Creative 与 CaptionArt 与白名单标签；拒绝外联、process / window /
            eval、ref、外部 URL、循环与多余导出。
          </p>
        </div>
      </div>
      <label className={styles.fieldLabel} htmlFor="render-ast-source-input">
        TSX 片段（浏览器示意校验）
      </label>
      <textarea
        id="render-ast-source-input"
        className={styles.sourceArea}
        data-testid="render-ast-source"
        rows={9}
        spellCheck={false}
        value={source}
        onChange={(event) => applySource(event.target.value)}
      />
      <div className={styles.toolbar}>
        <button
          type="button"
          className={sharedStyles.primaryButton}
          data-testid="render-ast-check-button"
          onClick={() => setResult(checkAstPreview(source))}
        >
          重新校验 AST
        </button>
      </div>
      <SampleButtons onPick={pickSample} />
      <AstResult result={result} />
    </section>
  )
}
