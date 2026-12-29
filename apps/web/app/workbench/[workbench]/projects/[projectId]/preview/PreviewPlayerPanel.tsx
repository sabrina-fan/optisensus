'use client'

import { useEffect, useState } from 'react'
import {
  coverageMessages,
  isReadyPreview,
  proxySpecText,
  sourceSpecText,
  type PreviewView,
  type ReadyPreview,
} from '../../../../../../lib/preview-model.ts'
import styles from './preview.module.css'

function TechnicalSpecs({ preview }: { preview: ReadyPreview }) {
  return (
    <>
      <div>
        <dt>代理配方</dt>
        <dd data-testid="preview-recipe">{preview.recipe.id}</dd>
      </div>
      <div>
        <dt>源片参数</dt>
        <dd data-testid="preview-source-spec">{sourceSpecText(preview.source)}</dd>
      </div>
      <div>
        <dt>代理参数</dt>
        <dd data-testid="preview-proxy-spec">{proxySpecText(preview.proxy)}</dd>
      </div>
      <div>
        <dt>播放授权</dt>
        <dd data-testid="preview-playback" data-expires={preview.playback.expiresAt}>
          {preview.playback.method} 短期读取授权 · 到期 {preview.playback.expiresAt}
        </dd>
      </div>
      <div>
        <dt>缓存</dt>
        <dd
          data-testid="preview-cache"
          data-hit={String(preview.cache.hit)}
          data-state={preview.cache.state}
          data-scope-hash={preview.cache.scopeHash}
        >
          {preview.cache.hit ? '摘要命中，复用已有代理' : '新生成代理'} · 作用域{' '}
          {preview.cache.scopeHash.slice(0, 12)}… · 到期 {preview.cache.expiresAt ?? ''}
        </dd>
      </div>
      <div>
        <dt>导出隔离</dt>
        <dd
          className={styles.guarantee}
          data-testid="preview-export-note"
          data-uses-original={String(preview.export.usesOriginal)}
          data-original-version={preview.export.sourceVersionId}
          data-proxy-version={preview.export.proxyVersionId ?? ''}
        >
          {preview.export.message} 原版本：{preview.export.sourceVersionId}；代理版本：
          {preview.export.proxyVersionId ?? ''}
        </dd>
      </div>
    </>
  )
}

function CoverageSpecs({ preview }: { preview: ReadyPreview }) {
  const messages = coverageMessages(preview.coverage)
  return (
    <>
      <div>
        <dt>覆盖与提示</dt>
        <dd
          data-testid="preview-coverage"
          data-gaps={String(preview.coverage.gaps.length)}
          data-warnings={String(preview.coverage.warnings.length)}
        >
          <span>
            源 {preview.coverage.sourceSeconds} 秒，代理 {preview.coverage.proxySeconds} 秒
          </span>
          {messages.length === 0 ? (
            <span className={styles.clean}>无缺帧提示</span>
          ) : (
            <ul className={styles.messages}>
              {messages.map((message) => (
                <li key={message} className={styles.gap}>
                  {message}
                </li>
              ))}
            </ul>
          )}
        </dd>
      </div>
    </>
  )
}

export function PreviewPlayer({ preview }: { preview: PreviewView }) {
  const [metadataReady, setMetadataReady] = useState(false)
  const playbackUrl = preview.playback?.url ?? ''
  useEffect(() => {
    setMetadataReady(false)
  }, [playbackUrl])
  if (!isReadyPreview(preview)) {
    return (
      <section className={styles.panel} data-testid="preview-player">
        <h2>代理播放</h2>
        <p className={styles.note} data-testid="preview-pending-note">
          代理生成中，平台正在转码；请稍后再次点击“生成或复用预览代理”继续。
        </p>
      </section>
    )
  }
  return (
    <section className={styles.panel} data-testid="preview-player">
      <div className={styles.head}>
        <h2>代理播放</h2>
        <span className={styles.badge}>
          {preview.recipe.width}×{preview.recipe.height} · {preview.recipe.fps}fps
        </span>
      </div>
      <video
        aria-label="代理视频"
        className={styles.video}
        data-testid="preview-video"
        data-src={preview.playback.url}
        data-metadata={metadataReady ? 'true' : 'false'}
        src={preview.playback.url}
        controls
        playsInline
        preload="metadata"
        onLoadedMetadata={() => setMetadataReady(true)}
      />
      <dl className={styles.specs}>
        <CoverageSpecs preview={preview} />
      </dl>
      <details>
        <summary>原片与代理参数、导出和授权</summary>
        <dl className={styles.specs}>
          <TechnicalSpecs preview={preview} />
        </dl>
      </details>
    </section>
  )
}
