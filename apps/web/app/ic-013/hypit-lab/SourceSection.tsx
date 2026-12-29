'use client'

import { useState, type ChangeEvent } from 'react'
import { importAllowedLink, importOwnUpload, type SourceResult } from './source-policy.ts'
import styles from './HypitLab.module.css'

const UPLOAD_MAX_BYTES = 64 * 1024 * 1024
const LINK_MAX_BYTES = 10 * 1024 * 1024

function SourceResultView({ testId, result }: { testId: string; result: SourceResult | null }) {
  if (result === null) {
    return (
      <p className={styles.muted} data-testid={testId} data-state="idle">
        尚未导入
      </p>
    )
  }
  if (!result.ok) {
    const diagnostic = result.diagnostic
    return (
      <div
        className={`${styles.result} ${styles.resultFail}`}
        data-testid={testId}
        data-state="failed"
        data-code={diagnostic.code}
      >
        <strong>已拒绝：{diagnostic.code}</strong>
        <p>{diagnostic.message}</p>
        {diagnostic.detail !== undefined && <p className={styles.monoSmall}>{diagnostic.detail}</p>}
      </div>
    )
  }
  const source = result.source
  return (
    <div
      className={`${styles.result} ${styles.resultOk}`}
      data-testid={testId}
      data-state="ok"
      data-kind={source.kind}
      data-file-name={source.fileName}
      data-origin={source.origin}
      data-bytes={source.bytes}
      data-sha256={source.sha256}
      data-mime={source.mimeType}
    >
      <strong>已接受：{source.fileName}</strong>
      <dl className={styles.kv}>
        <div>
          <dt>来源</dt>
          <dd>{source.origin}</dd>
        </div>
        <div>
          <dt>类型</dt>
          <dd>{source.mimeType}</dd>
        </div>
        <div>
          <dt>大小</dt>
          <dd>{source.bytes} 字节</dd>
        </div>
        <div>
          <dt>SHA-256</dt>
          <dd className={styles.monoSmall}>{source.sha256}</dd>
        </div>
      </dl>
    </div>
  )
}

function useUploadSource() {
  const [result, setResult] = useState<SourceResult | null>(null)
  const [busy, setBusy] = useState(false)
  async function onFileChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0]
    if (file === undefined) return
    setBusy(true)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const outcome = await importOwnUpload(
        { fileName: file.name, bytes, mimeType: file.type },
        { allowedLinkOrigins: [], maxBytes: UPLOAD_MAX_BYTES },
      )
      setResult(outcome)
    } finally {
      event.target.value = ''
      setBusy(false)
    }
  }
  return { result, busy, onFileChange }
}

function useLinkSource() {
  const [value, setValue] = useState('')
  const [result, setResult] = useState<SourceResult | null>(null)
  const [busy, setBusy] = useState(false)
  async function run(raw: string): Promise<void> {
    setBusy(true)
    try {
      setResult(
        await importAllowedLink(raw, {
          allowedLinkOrigins: [window.location.origin],
          maxBytes: LINK_MAX_BYTES,
          timeoutMs: 5000,
        }),
      )
    } finally {
      setBusy(false)
    }
  }
  async function importFixture(): Promise<void> {
    const url = `${window.location.origin}/ic-013/fixtures/cuts.mp4`
    setValue(url)
    await run(url)
  }
  return { value, setValue, result, busy, run, importFixture }
}

function UploadForm() {
  const upload = useUploadSource()
  return (
    <div className={styles.subPanel}>
      <h3>本人上传</h3>
      <p className={styles.hint}>校验文件名、非空与大小上限，浏览器内计算 SHA-256；不连接真实对象存储。</p>
      <input
        className={styles.fileInput}
        type="file"
        aria-label="选择本地视频文件"
        data-testid="hypit-upload-input"
        onChange={(event) => void upload.onFileChange(event)}
        disabled={upload.busy}
      />
      <SourceResultView testId="hypit-upload-result" result={upload.result} />
    </div>
  )
}

function LinkForm() {
  const link = useLinkSource()
  return (
    <div className={styles.subPanel}>
      <h3>允许链接导入</h3>
      <p className={styles.hint}>
        仅允许同源白名单；未授权、带凭据、重定向、类型不符、超限或超时都在下载前/后拒绝。
      </p>
      <div className={styles.row}>
        <input
          className={styles.textInput}
          data-testid="hypit-link-input"
          value={link.value}
          onChange={(event) => link.setValue(event.target.value)}
          placeholder="https://允许来源/参考片.mp4"
        />
        <button
          className={styles.primaryButton}
          type="button"
          data-testid="hypit-link-import"
          disabled={link.busy}
          onClick={() => void link.run(link.value)}
        >
          导入链接
        </button>
        <button
          className={styles.secondaryButton}
          type="button"
          data-testid="hypit-link-fixture"
          disabled={link.busy}
          onClick={() => void link.importFixture()}
        >
          导入同源合成样例
        </button>
      </div>
      <SourceResultView testId="hypit-link-result" result={link.result} />
    </div>
  )
}

export function SourceSection() {
  return (
    <section id="source" className={styles.panel} data-testid="hypit-source-panel">
      <div className={styles.panelHeader}>
        <div>
          <h2>来源导入与授权拒绝</h2>
          <p className={styles.hint}>合成输入演示：本人上传与允许链接通过；未授权来源不发起请求。</p>
        </div>
      </div>
      <div className={styles.twoColumns}>
        <UploadForm />
        <LinkForm />
      </div>
    </section>
  )
}
