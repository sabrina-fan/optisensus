'use client'

import { useEffect, useRef, useState } from 'react'
import { requestEditorAssetReadUrl } from '../../../lib/editor-client.ts'
import styles from './entry.module.css'

type PictureProps = {
  base: string
  assetId: string
  versionId: string
  kind: 'image' | 'video'
  name: string
  playback?: string
}

function Picture({ base, assetId, versionId, kind, name, playback }: PictureProps) {
  const box = useRef<HTMLSpanElement>(null)
  const [failed, setFailed] = useState(false)
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!box.current || playback !== undefined) return
    let active = true
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      void requestEditorAssetReadUrl(base, assetId, versionId).then(
        (value) => {
          if (active) setUrl(value)
        },
        () => {
          if (active) setFailed(true)
        },
      )
    })
    observer.observe(box.current)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [base, assetId, versionId, playback])
  const src = playback ?? url
  return (
    <span ref={box} className={styles.picture}>
      {failed ? (
        '缩略图不可用'
      ) : !src ? (
        '正在载入…'
      ) : kind === 'image' ? (
        <img alt={name} src={src} draggable={false} onError={() => setFailed(true)} />
      ) : (
        <video
          aria-label={name}
          muted
          playsInline
          preload="metadata"
          src={src}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  )
}
export function AssetPicture(props: PictureProps) {
  return <Picture key={props.base + ':' + props.assetId + ':' + props.versionId} {...props} />
}
