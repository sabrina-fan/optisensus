'use client'
import { useEffect, useState } from 'react'
import { requestEditorAssetReadUrl } from '../../../../../../lib/editor-client.ts'
import { referenceAssetKey } from '../../../../../../lib/reference-proposal-model.ts'
import type { ReferenceVideoAsset } from '../../../../../../lib/reference-proposal-types.ts'
import styles from './reference.module.css'

function Player({ base, asset }: { base: string; asset: ReferenceVideoAsset }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let current = true
    void requestEditorAssetReadUrl(base, asset.assetId, asset.versionId).then(
      (value) => {
        if (current) setUrl(value)
      },
      () => {
        if (current) setFailed(true)
      },
    )
    return () => {
      current = false
    }
  }, [base, asset.assetId, asset.versionId, attempt])
  if (failed)
    return (
      <div role="status" className={styles.warning}>
        无法预览，请检查素材授权。
        <button
          className="os-button"
          onClick={() => {
            setUrl('')
            setFailed(false)
            retry(attempt + 1)
          }}
        >
          重试预览
        </button>
      </div>
    )
  if (!url) return <p role="status">正在加载画面…</p>
  return (
    <video
      src={url}
      controls
      muted
      playsInline
      preload="metadata"
      aria-label={asset.name}
      onError={() => setFailed(true)}
    />
  )
}

type MonitorProps = {
  canWrite: boolean
  base: string
  assets: ReferenceVideoAsset[]
  video: string
  reference: string
}
function monitorSource(video: string, reference: string, original: boolean) {
  const both = Boolean(video && reference && video !== reference)
  return { both, key: both && original ? video : reference || video }
}
export function ReferenceMonitor({ canWrite, base, assets, video, reference }: MonitorProps) {
  const [original, showOriginal] = useState(false)
  const { both, key } = monitorSource(video, reference, original)
  const asset = key ? assets.find((a) => referenceAssetKey(a) === key) : assets[0]
  if (!asset)
    return (
      <p className={styles.note}>
        {!canWrite
          ? '当前视频版本不可用。'
          : key
            ? '所选版本不可用，请重新选片。'
            : '项目中暂无视频，可先从素材库添加。'}
      </p>
    )
  return (
    <figure className={styles.monitor}>
      <Player key={referenceAssetKey(asset)} base={base} asset={asset} />
      <figcaption className={styles.actions}>
        <span>
          {!key ? '素材预览' : key === reference ? '参考片' : '原片'} · {asset.name}
        </span>
        {both ? (
          <button type="button" className="os-button" onClick={() => showOriginal(!original)}>
            查看{original ? '参考片' : '原片'}
          </button>
        ) : null}
      </figcaption>
    </figure>
  )
}
