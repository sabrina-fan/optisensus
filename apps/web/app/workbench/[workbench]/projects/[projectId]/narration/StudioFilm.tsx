'use client'

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PreviewPlayer } from './FinalCompositionCard.tsx'
import type { FinalCompositionState } from './use-final-composition.ts'
import type { SegmentReviewState } from './use-segment-review.ts'
import type { JmTask } from '../../../../../../lib/narration-types.ts'
import { issueSegmentPreviewGrant } from '../../../../../../lib/jm-review-client.ts'
import { previewTaskMedia, taskMediaSnapshot } from '../../../../../../lib/jm-library-client.ts'
import { runAuthoringTask } from './authoring-scope.ts'
import { useAuthoringScope } from './use-authoring-scope.ts'
import { STATE_LABELS } from './segment-review-format.ts'
import css from './stage.module.css'

const Destination = createContext<HTMLDivElement | null>(null)
const Mount = createContext<((element: HTMLDivElement | null) => void) | null>(null)

type Slot = { node: HTMLDivElement; index: number; person: string | undefined }
const SegmentTarget = createContext<Slot | null>(null)
const SetTarget = createContext<((value: Slot | null) => void) | null>(null)

export function SegmentSlot({ index, person }: { index: number; person: string | undefined }) {
  const set = useContext(SetTarget)
  const mount = useCallback(
    (node: HTMLDivElement | null) => set?.(node ? { node, index, person } : null),
    [set, index, person],
  )
  return <div className={css.media} ref={mount} />
}

export function FilmScreen({ children }: { children: ReactNode }) {
  const [slot, set] = useState<Slot | null>(null)
  const [target, mount] = useState<HTMLDivElement | null>(null)
  return (
    <Mount.Provider value={mount}>
      <Destination.Provider value={target}>
        <SetTarget.Provider value={set}>
          <SegmentTarget.Provider value={slot}>{children}</SegmentTarget.Provider>
        </SetTarget.Provider>
      </Destination.Provider>
    </Mount.Provider>
  )
}

export function FilmSlot() {
  const mount = useContext(Mount)
  return <div className={css.film} ref={mount} />
}

// 只展示本次请求新取得的预览，重新授权失败时不能重新挂载旧地址。
export function useFilmScreen(final: FinalCompositionState) {
  const [request, setRequest] = useState<{
    screen: 'desk' | 'panel'
    previous: FinalCompositionState['preview']
  } | null>(null)
  function open(screen: 'desk' | 'panel', id: string) {
    setRequest({ screen, previous: final.preview })
    final.previewComposition(id)
  }
  const screen = request?.screen
  const preview = final.preview === request?.previous ? null : final.preview
  return {
    panel: {
      ...final,
      preview: screen === 'panel' ? preview : null,
      previewComposition: (id: string) => open('panel', id),
    },
    desk: screen === 'desk' ? preview : null,
    error: screen === 'desk' && final.notice?.tone === 'error' ? final.notice.text : null,
    show: (id: string) => open('desk', id),
    close: () => setRequest(null),
  }
}

type FilmProps = { final: FinalCompositionState; screen: ReturnType<typeof useFilmScreen> }
function FilmControls({ final, screen }: FilmProps) {
  if (final.error)
    return (
      <button type="button" disabled={final.loading} onClick={final.reload}>
        成片加载失败 · 重试
      </button>
    )
  const current = final.data?.compositions.find(
    (item) => item.isCurrent && item.compositionId === final.data?.currentCompositionId,
  )
  if (!current) return <span>{final.loading ? '正在读取成片…' : '暂无成片'}</span>
  const visible = screen.desk?.compositionId === current.compositionId
  return (
    <>
      <PreviewPlayer composition={current} preview={screen.desk} />
      <button
        type="button"
        disabled={final.action !== null || final.loading}
        onClick={visible ? screen.close : () => screen.show(current.compositionId)}
      >
        {visible ? '返回台词' : '预览当前成片'} · v{current.versionNumber}
      </button>
      {screen.error && <span role="alert">{screen.error}</span>}
    </>
  )
}

export function StudioFilm(props: FilmProps) {
  const target = useContext(Destination)
  return target ? createPortal(<FilmControls {...props} />, target) : null
}

// 使用复核面板已经取得的版本，不再加载一次列表。切段、换轮和撤权都销毁播放器。
type ScreenProps = {
  workspaceId: string
  projectId: string
  currentTask: JmTask | null
  review: SegmentReviewState
}
export function SegmentScreen({ workspaceId, projectId, currentTask, review }: ScreenProps) {
  const slot = useContext(SegmentTarget)
  if (!slot || !currentTask) return null
  const segment =
    review.data?.taskId === currentTask.id
      ? review.data.segments.find((row) => row.index === slot.index)
      : null
  const version = segment?.activeVersionId
  const player = review.error ? (
    <span>片段读取失败，请在复核片段中重试。</span>
  ) : review.loading || !segment ? (
    <span>正在核对片段…</span>
  ) : (
    <Clip
      key={[
        workspaceId,
        projectId,
        currentTask.id,
        currentTask.version,
        currentTask.round_key,
        slot.index,
        version,
        slot.person,
      ].join('/')}
      workspaceId={workspaceId}
      projectId={projectId}
      taskId={currentTask.id}
      index={slot.index}
      person={slot.person}
      voice={referenceVoice(slot, currentTask)}
      version={version}
      status={version ? 'v' + segment.versionNumber + ' · ' + STATE_LABELS[segment.state] : '本段暂无视频'}
    />
  )
  return createPortal(player, slot.node)
}

function referenceVoice(slot: Slot, task: JmTask) {
  return slot.person ? taskMediaSnapshot(task, 'voice') : undefined
}

type ClipProps = Pick<ScreenProps, 'workspaceId' | 'projectId'> & {
  taskId: string
  index: number
  person: string | undefined
  voice: string | undefined
  version: string | null | undefined
  status: string
}
async function clipUrl({ workspaceId, projectId, taskId, index, person, version }: ClipProps) {
  if (version) {
    const grant = await issueSegmentPreviewGrant(workspaceId, projectId, taskId, index, version)
    return grant.url
  }
  if (!person) throw new Error()
  return previewTaskMedia(workspaceId, projectId, taskId, 'person', person)
}
function Clip(props: ClipProps) {
  const { workspaceId, projectId, taskId, index, person, version, status } = props
  const scope = useAuthoringScope({ workspaceId, projectId, taskId })
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const label = version ? '播放第 ' + (index + 1) + ' 段' : '查看人物参考'
  const [audioUrl, setAudioUrl] = useState('')
  function close() {
    setAudioUrl('')
    setUrl('')
  }
  function fail() {
    close()
    setFailed(true)
  }
  const task = {
    scope,
    key: 'preview-' + index,
    exclusive: true,
    start: () => {
      setBusy(true)
      setFailed(false)
      close()
    },
    failure: fail,
    finish: () => setBusy(false),
  }
  function open() {
    void runAuthoringTask({ ...task, work: () => clipUrl(props), success: setUrl })
  }
  function listen() {
    const snapshot = props.voice
    if (!snapshot) return
    void runAuthoringTask({
      ...task,
      work: () => previewTaskMedia(workspaceId, projectId, taskId, 'voice', snapshot),
      success: setAudioUrl,
    })
  }
  const controls = { status, person, voice: props.voice, version, busy, label, open, close, listen }
  return (
    <>
      <ClipControls {...controls} playing={url || audioUrl} />
      {failed && <span role="alert">无法播放，请核对素材与授权后再试。</span>}
      {audioUrl ? (
        <audio aria-label="任务音色参考" controls src={audioUrl} onError={fail} />
      ) : url ? (
        <video aria-label={label} controls playsInline src={url} onError={fail} />
      ) : (
        !version && <small>可先按时长试读，或在复核片段中上传视频。</small>
      )}
    </>
  )
}

type Controls = Pick<ClipProps, 'status' | 'version' | 'person' | 'voice'> & {
  playing: string
  label: string
  busy: boolean
  open: () => void
  close: () => void
  listen: () => void
}

function ClipControls({
  status,
  version,
  person,
  voice,
  busy,
  playing,
  label,
  open,
  close,
  listen,
}: Controls) {
  return (
    <div className={css.controls}>
      <strong>{status}</strong>
      {(version || person) && (
        <button type="button" disabled={busy} onClick={playing ? close : open}>
          {busy ? '正在申请授权…' : playing ? '关闭预览' : label}
        </button>
      )}
      {voice && !playing && (
        <button type="button" disabled={busy} onClick={listen}>
          试听音色参考
        </button>
      )}
    </div>
  )
}
