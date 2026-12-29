'use client'

import { useRef, useState } from 'react'
import { openStudioBook, type StudioExport } from '../../../../../../lib/book-studio-client.ts'
import { asRecord } from '../../../../../../lib/identity-client.ts'
import { sha256OfBlob } from '../../../../../../lib/upload-stream.ts'
import styles from './book-studio.module.css'
import previewStyles from './preview.module.css'

export type FilmScope = { base: string; bookId: string; draftId: string }

function validAudioSize(size: unknown) {
  return typeof size === 'number' && Number.isInteger(size) && size > 0 && size <= 100_000_000
}

function hasOriginalVoice(entry: StudioExport) {
  const source = asRecord('initialSound' in entry ? entry.initialSound : undefined)
  return (
    source &&
    source.versionId === entry.source &&
    typeof source.sha256 === 'string' &&
    /^[a-f0-9]{64}$/iu.test(source.sha256) &&
    validAudioSize(source.byteSize) &&
    typeof source.contentType === 'string' &&
    source.contentType.startsWith('audio/')
  )
}

async function readPlayback({ base, bookId, draftId }: FilmScope, entry: StudioExport) {
  const book = await openStudioBook(base, bookId)
  if (book.id !== bookId) return null
  const draft = book.drafts.find((item) => item.id === draftId)
  return (
    draft?.exports.find(
      (item) =>
        item.id === entry.id && item.filmVersionId === entry.filmVersionId && item.sha256 === entry.sha256,
    )?.playbackUrl ?? null
  )
}

function FilmPlayer({ entry, onError }: { entry: StudioExport; onError: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  async function toggle() {
    const player = video.current
    if (!player) return
    if (!player.paused) {
      player.pause()
      return
    }
    player.muted = false
    if (player.volume === 0) player.volume = 1
    try {
      await player.play()
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      onError()
    }
  }
  return (
    <>
      <button type="button" className="os-button os-button--secondary" onClick={() => void toggle()}>
        {playing ? '暂停试听' : '试听成片'}
      </button>
      <video
        ref={video}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={onError}
        className={previewStyles.film}
        data-testid="book-studio-film"
        data-revision={entry.revision}
        data-option={entry.motionCheck.palette}
        src={entry.playbackUrl ?? undefined}
        controls
        playsInline
        preload="metadata"
      />
    </>
  )
}

function FilmDownload({ scope, entry }: { scope: FilmScope; entry: StudioExport }) {
  const [state, setState] = useState<'ready' | 'pending' | 'failed'>('ready')
  const pending = useRef(false)
  async function download() {
    if (pending.current) return
    pending.current = true
    setState('pending')
    try {
      const url = await readPlayback(scope, entry)
      if (!url) throw new Error('未获成片授权')
      const response = await fetch(url, { cache: 'no-store', credentials: 'omit' })
      if (!response.ok) throw new Error('成片获取失败')
      const file = await response.blob()
      if ((await sha256OfBlob(file)) !== entry.sha256) throw new Error('成片校验失败')
      const link = document.createElement('a')
      link.download = entry.file
      link.href = URL.createObjectURL(file)
      try {
        link.click()
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      }
      setState('ready')
    } catch {
      setState('failed')
    } finally {
      pending.current = false
    }
  }
  return (
    <>
      <button
        type="button"
        className="os-button os-button--secondary"
        disabled={state === 'pending'}
        onClick={() => void download()}
      >
        {state === 'pending' ? '正在下载…' : '下载 MP4'}
      </button>
      {state === 'failed' && (
        <p className={styles.note} role="alert">
          下载失败，请检查访问权限或稍后重试。
        </p>
      )}
    </>
  )
}

function ExportLinks({ entry, scope }: { entry: StudioExport; scope: FilmScope }) {
  return (
    <div className={previewStyles.exportLinks}>
      <FilmDownload entry={entry} scope={scope} />
      {entry.playbackUrl ? (
        <a
          className={previewStyles.link}
          data-testid="book-studio-film-link"
          href={entry.playbackUrl}
          target="_blank"
          rel="noreferrer"
        >
          打开成片
        </a>
      ) : null}
      {entry.srtUrl ? (
        <a
          className={previewStyles.link}
          data-testid="book-studio-srt-link"
          href={entry.srtUrl}
          download={entry.srt}
        >
          下载字幕 {entry.srt}
        </a>
      ) : null}
      {entry.projectUrl ? (
        <a
          className={previewStyles.link}
          data-testid="book-studio-project-link"
          href={entry.projectUrl}
          download={entry.project}
        >
          下载工程 {entry.project}
        </a>
      ) : null}
    </div>
  )
}

export function StudioFilmPlayback({ entry, scope }: { entry: StudioExport; scope: FilmScope }) {
  const [url, setUrl] = useState(entry.playbackUrl)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  async function retry() {
    setLoading(true)
    try {
      const next = await readPlayback(scope, entry)
      setUrl(next)
      setFailed(!next)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }
  const current = { ...entry, playbackUrl: url }
  return (
    <>
      <div data-testid="book-studio-film-sound">
        <strong>{hasOriginalVoice(entry) ? '自动混音方案 · 原配音已绑定' : '成片声音'}</strong>
        <p className={styles.hint}>配乐与动作音效的实际使用情况未记录。</p>
      </div>
      {url ? (
        <FilmPlayer entry={current} onError={() => setUrl(null)} />
      ) : (
        <>
          <p role="status" className={styles.note}>
            {failed ? '未获取到本版成片，请检查访问权限。' : '成片地址暂不可用，链接可能已过期。'}
          </p>
          <button
            type="button"
            className="os-button os-button--secondary"
            disabled={loading}
            onClick={() => void retry()}
          >
            {loading ? '正在获取…' : '重新获取播放授权'}
          </button>
        </>
      )}
      <ExportLinks entry={current} scope={scope} />
    </>
  )
}
