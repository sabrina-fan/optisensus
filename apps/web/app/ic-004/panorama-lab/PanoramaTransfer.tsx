'use client'

import { useState } from 'react'
import type { PanoramaSource } from './fixtures.ts'
import { importPanoramaView, serializePanoramaView, type PanoramaView } from './panorama-view.ts'
import styles from './PanoramaLab.module.css'

type TransferFeedback = { state: 'info' | 'ok' | 'error'; text: string }

function ExportBlock(props: { source: PanoramaSource; view: PanoramaView }) {
  const [exportText, setExportText] = useState('')
  const [feedback, setFeedback] = useState<TransferFeedback>({
    state: 'info',
    text: '导出内容绑定当前图源标识与摘要，可在同一图源回读。',
  })
  const handleExport = (): void => {
    const sourceRef = { key: props.source.key, digest: props.source.digest }
    const serialized = serializePanoramaView(sourceRef, props.view)
    if (!serialized.ok) {
      setFeedback({ state: 'error', text: `导出失败：${serialized.reason}` })
      return
    }
    setExportText(serialized.value)
    setFeedback({
      state: 'ok',
      text: `已导出 ${props.source.title} 的视角参数（绑定图源与摘要）`,
    })
  }
  return (
    <div className={styles.controlBlock}>
      <div className={styles.blockTitle}>导出视角参数</div>
      <button type="button" className={styles.button} data-testid="view-export" onClick={handleExport}>
        导出当前视角 JSON
      </button>
      <pre className={styles.jsonBox} data-testid="view-export-json">
        {exportText}
      </pre>
      <p className={styles.status} data-testid="view-export-message" data-state={feedback.state}>
        {feedback.text}
      </p>
    </div>
  )
}

function ImportBlock(props: { source: PanoramaSource; onImported: (view: PanoramaView) => void }) {
  const [importText, setImportText] = useState('')
  const [feedback, setFeedback] = useState<TransferFeedback>({
    state: 'info',
    text: '仅接受同一图源且参数合法的 JSON；非法导入不会改写旧记录。',
  })
  const handleImport = (): void => {
    const sourceRef = { key: props.source.key, digest: props.source.digest }
    const result = importPanoramaView(window.localStorage, sourceRef, importText)
    if (!result.ok) {
      setFeedback({
        state: 'error',
        text: `拒绝导入：${result.reason}；当前视角与旧记录保持不变`,
      })
      return
    }
    props.onImported(result.value)
    setFeedback({
      state: 'ok',
      text: `已按图源 ${props.source.title} 回读视角参数：yaw ${result.value.yaw}° · pitch ${result.value.pitch}° · fov ${result.value.fov}°`,
    })
  }
  return (
    <div className={styles.controlBlock}>
      <div className={styles.blockTitle}>回读视角参数</div>
      <textarea
        className={styles.textarea}
        rows={4}
        data-testid="view-import-json"
        value={importText}
        onChange={(event) => setImportText(event.target.value)}
        placeholder="粘贴同一图源导出的视角 JSON…"
        aria-label="待回读的视角参数 JSON"
      />
      <button type="button" className={styles.button} data-testid="view-import" onClick={handleImport}>
        回读视角参数
      </button>
      <p className={styles.status} data-testid="view-import-message" data-state={feedback.state}>
        {feedback.text}
      </p>
    </div>
  )
}

export function PanoramaTransfer(props: {
  source: PanoramaSource
  view: PanoramaView
  onImported: (view: PanoramaView) => void
}) {
  return (
    <div className={styles.transferGrid} data-testid="view-transfer">
      <ExportBlock source={props.source} view={props.view} />
      <ImportBlock source={props.source} onImported={props.onImported} />
    </div>
  )
}
