'use client'

import styles from './Library.module.css'
import type { PersonalAssetEntryView } from '../../../lib/personal-assets-model.ts'
import type { PersonalAssetPreviewMap } from '../../../lib/personal-assets-previews.ts'

type MediaProps = {
  entry: PersonalAssetEntryView
  url: string
}

function PreviewMedia({ entry, url }: MediaProps) {
  const common = {
    'data-testid': `personal-asset-${entry.kind}`,
    'data-entry-id': entry.id,
    'data-version-id': entry.assetVersionId ?? '',
    src: url,
  }
  if (entry.kind === 'video') {
    return (
      <video
        {...common}
        key={url}
        className={styles.previewMedia}
        controls
        muted
        playsInline
        preload="auto"
      />
    )
  }
  if (entry.kind === 'audio') {
    return <audio {...common} key={url} className={styles.previewAudio} controls preload="auto" />
  }
  return (
    <img
      {...common}
      key={url}
      className={styles.previewImage}
      alt={entry.title}
      width={entry.file?.width ?? undefined}
      height={entry.file?.height ?? undefined}
    />
  )
}

export function PersonalAssetPreview({
  entry,
  previews,
}: {
  entry: PersonalAssetEntryView
  previews: PersonalAssetPreviewMap
}) {
  if (entry.kind === 'text') return null
  if (entry.kind === 'model') {
    const thumbnail = entry.metadata?.thumbnail
    return (
      <div>
        {typeof thumbnail === 'string' && thumbnail.startsWith('data:image/jpeg;base64,') && (
          <img alt={entry.title} src={thumbnail} width={80} height={80} />
        )}
        在三维导演台中添加模型
      </div>
    )
  }
  const preview = previews[entry.id]
  if (!preview) {
    return (
      <p className={styles.previewWait} data-testid="personal-preview-wait">
        预览授权加载中…
      </p>
    )
  }
  if (!preview.ok) {
    return (
      <p className={styles.previewError} data-testid="personal-preview-error" role="alert">
        {preview.message}
      </p>
    )
  }
  return <PreviewMedia entry={entry} url={preview.url} />
}
