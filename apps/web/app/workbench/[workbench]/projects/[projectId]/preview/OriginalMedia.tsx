'use client'

import { useState, type ReactNode } from 'react'
import { requestEditorAssetReadUrl } from '../../../../../../lib/preview-client.ts'
import type { PreviewAssetSummary } from '../../../../../../lib/preview-model.ts'
import styles from './preview.module.css'

export function OriginalMedia({
  base,
  asset,
  versionId,
  children,
}: {
  base: string
  asset: PreviewAssetSummary
  versionId: string
  children: ReactNode
}) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const type = asset.currentVersion?.contentType?.split('/')[0]
  const label = type === 'image' ? '原图' : type === 'audio' ? '音频' : '原片'

  async function open() {
    setBusy(true)
    setError('')
    try {
      setUrl(await requestEditorAssetReadUrl(base, asset.id, versionId))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '原件读取授权失败。')
    } finally {
      setBusy(false)
    }
  }
  function failed() {
    setUrl('')
    setError('无法打开原件，请重试或选择其他素材。')
  }
  return (
    <>
      <div className={styles.empty}>
        <button
          type="button"
          className="os-button os-button--primary"
          disabled={busy}
          onClick={() => (url ? setUrl('') : void open())}
        >
          {busy ? '正在读取…' : (url ? '收起' : '查看') + label}
        </button>
        {children}
      </div>
      {error && (
        <p role="alert" className={styles.note}>
          {error}
        </p>
      )}
      {url && <OriginalPlayer type={type} url={url} name={asset.name} failed={failed} />}
    </>
  )
}

function OriginalPlayer({
  type,
  url,
  name,
  failed,
}: {
  type: string | undefined
  url: string
  name: string
  failed: () => void
}) {
  return (
    <div data-testid="preview-original">
      {type === 'image' ? (
        <img className={styles.video} src={url} alt={name} onError={failed} />
      ) : type === 'audio' ? (
        <audio src={url} controls aria-label={name} onError={failed} />
      ) : (
        <video className={styles.video} controls playsInline src={url} aria-label={name} onError={failed} />
      )}
    </div>
  )
}
