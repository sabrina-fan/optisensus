'use client'

import { useEffect, useRef, useState } from 'react'
import type { StudioExport } from '../../../../../../lib/book-studio-client.ts'
import { FilmSoundSummary } from './StudioCreationSound.tsx'
import { asRecord } from '../../../../../../lib/identity-client.ts'
import { useWorkbenchSession } from '../../../../WorkbenchSessionProvider.tsx'
import {
  downloadExport,
  readExport,
  type DownloadKind,
  type FilmScope,
} from '../../../../../../lib/book-studio-download.ts'
import styles from './book-studio.module.css'
import previewStyles from './preview.module.css'

export type { FilmScope } from '../../../../../../lib/book-studio-download.ts'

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

type DownloadProps = { scope: FilmScope; entry: StudioExport; kind: DownloadKind }

function useExportDownload({ scope, entry, kind }: DownloadProps) {
  const session = useWorkbenchSession()
  const account = useRef(session?.user?.accountKey).current
  const [state, setState] = useState<'ready' | 'pending' | 'failed'>('ready')
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  async function download() {
    if (pending.current) return
    const request = new AbortController()
    pending.current = request
    setState('pending')
    try {
      if (!account || session?.user?.accountKey !== account) throw new Error('请重新登录')
      await downloadExport(scope, entry, kind, account, request.signal)
      setState('ready')
    } catch {
      if (!request.signal.aborted) setState('failed')
    } finally {
      pending.current = null
    }
  }
  return { state, download }
}

function ExportDownload(props: DownloadProps) {
  const { entry, kind } = props
  const { state, download } = useExportDownload(props)
  const busy = state === 'pending'
  const label = kind === 'srt' ? '字幕' : kind === 'project' ? '工程' : 'MP4'
  return (
    <>
      {kind === 'film' ? (
        <button
          type="button"
          className="os-button os-button--secondary"
          disabled={busy}
          onClick={() => void download()}
        >
          {busy ? '正在下载…' : '下载 MP4'}
        </button>
      ) : (
        <a
          className={previewStyles.link}
          data-testid={'book-studio-' + kind + '-link'}
          href={(kind === 'srt' ? entry.srtUrl : entry.projectUrl) ?? undefined}
          download={entry[kind]}
          aria-disabled={busy}
          onClick={(event) => {
            event.preventDefault()
            void download()
          }}
        >
          {busy ? '正在下载…' : '下载' + label + ' ' + entry[kind]}
        </a>
      )}
      {state === 'failed' && (
        <p className={styles.note} role="alert">
          {label}下载失败，请检查访问权限或稍后重试。
        </p>
      )}
    </>
  )
}

function ExportLinks({ entry, scope }: { entry: StudioExport; scope: FilmScope }) {
  return (
    <div className={previewStyles.exportLinks}>
      <ExportDownload kind="film" entry={entry} scope={scope} />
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
      {entry.srtUrl && <ExportDownload kind="srt" entry={entry} scope={scope} />}
      {entry.projectUrl && <ExportDownload kind="project" entry={entry} scope={scope} />}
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
      const next = (await readExport(scope, entry))?.playbackUrl ?? null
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
        <FilmSoundSummary
          bound={!!hasOriginalVoice(entry)}
          value={'creationSound' in entry ? entry.creationSound : null}
        />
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
