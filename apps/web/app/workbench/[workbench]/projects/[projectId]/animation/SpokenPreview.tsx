import { useEffect, useRef, useState } from 'react'
import { requestEditorAssetReadUrl } from '../../../../../../lib/editor-client.ts'
import type { EditorRevisionDetail } from '../../../../../../lib/editor-types.ts'
import { previewBasePath } from '../../../../../../lib/preview-client.ts'
import type { SpokenProject } from '../../../../../../lib/animation-spoken.ts'
import styles from './animation.module.css'
import toolStyles from './animation-tools.module.css'

function useCutPlayback(active: EditorRevisionDetail, url: string) {
  const { source, pauseTrim } = active.snapshot
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const element = video.current
    if (!element || !pauseTrim?.cuts.length) return
    let frame = 0
    function skip() {
      if (!element) return
      const position = element.currentTime * source.fps
      const cut = pauseTrim?.cuts.find((c) => position >= c.fromFrame && position < c.toFrame)
      if (cut && !element.seeking) element.currentTime = cut.toFrame / source.fps
    }
    function tick() {
      skip()
      if (!element?.paused) frame = requestAnimationFrame(tick)
    }
    const stop = () => cancelAnimationFrame(frame)
    element.addEventListener('play', tick)
    element.addEventListener('pause', stop)
    element.addEventListener('seeked', skip)
    return () => {
      stop()
      element.removeEventListener('play', tick)
      element.removeEventListener('pause', stop)
      element.removeEventListener('seeked', skip)
    }
  }, [url, pauseTrim, source.fps])
  return video
}

export function SpokenPreview({ project, active }: { project: SpokenProject; active: EditorRevisionDetail }) {
  const { source, pauseTrim } = active.snapshot
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const video = useCutPlayback(active, url)
  const applied = Boolean(pauseTrim?.cuts.length)
  const open = async () => {
    setBusy(true)
    setError('')
    try {
      const base = previewBasePath(project.workspaceId, 'cy', project.projectId)
      setUrl(await requestEditorAssetReadUrl(base, source.asset.assetId, source.asset.versionId))
    } catch {
      setError('原片预览授权失败，请重新核对。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {url ? (
        <video
          className={toolStyles.spokenVideo}
          ref={video}
          controls
          playsInline
          aria-label="口播停顿预览"
          src={url}
          onError={() => {
            setUrl('')
            setError('原片播放失败，请重新获取授权。')
          }}
        />
      ) : (
        <button
          className="os-button os-button--ghost"
          type="button"
          disabled={busy}
          onClick={() => void open()}
        >
          {busy ? '正在授权…' : applied ? '试听已确认剪点' : '试听原片'}
        </button>
      )}
      {url ? (
        <small className={styles.hint}>
          {applied ? '按原片时间播放，跳过已确认停顿。' : '播放完整原片。'}
        </small>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </>
  )
}
