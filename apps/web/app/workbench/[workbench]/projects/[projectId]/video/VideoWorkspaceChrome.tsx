'use client'

import { ActionButton } from '@optisensus/ui'
import { useLayoutEffect, useRef, useState } from 'react'
import type { VideoNotice } from '../../../../../../lib/video-generation-types.ts'
import type { VideoWorkspaceController } from './video-workspace-types.ts'
import { ReadonlyModel, VideoModelPanel } from './VideoModelPanel.tsx'
import styles from './video.module.css'

export function NoticeBar({ notice }: { notice: VideoNotice | null }) {
  if (!notice) return null
  return (
    <p
      className={notice.tone === 'ok' ? styles.noticeOk : styles.noticeError}
      role={notice.tone === 'ok' ? 'status' : 'alert'}
      data-testid="video-notice"
      data-tone={notice.tone}
    >
      {notice.text}
    </p>
  )
}

function LoadStatus({
  loading,
  error,
  onRetry,
}: {
  loading: boolean
  error: string | null
  onRetry: () => void | Promise<void>
}) {
  return (
    <>
      {loading ? (
        <p role="status" className={styles.panel} data-testid="video-loading">
          正在加载授权视频模型与项目素材…
        </p>
      ) : null}
      {error ? (
        <div role="alert" className={styles.loadError} data-testid="video-load-error">
          <span>{error}</span>
          <ActionButton label="重新加载" variant="secondary" testId="video-load-retry" onClick={onRetry} />
        </div>
      ) : null}
    </>
  )
}

export function VideoEditor({ state, canWrite }: { state: VideoWorkspaceController; canWrite: boolean }) {
  const retrying = useRef(false)
  const editor = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!retrying.current || state.loading) return
    retrying.current = false
    const area = editor.current
    if (!area || document.activeElement !== document.body) return
    const field = area.querySelector<HTMLElement>('textarea:enabled, select:enabled, button:enabled, summary')
    const target = field ?? area
    target.focus()
  }, [state.loading, state.loadError])
  function retry() {
    if (retrying.current) return
    retrying.current = true
    return state.reload()
  }
  return (
    <div id={canWrite ? 'video-editor' : undefined} ref={editor} tabIndex={-1}>
      {state.loading || state.loadError ? (
        <LoadStatus loading={state.loading} error={state.loadError} onRetry={retry} />
      ) : canWrite || !state.policies.length ? (
        <VideoModelPanel state={state} canWrite={canWrite} />
      ) : (
        <ReadonlyModel state={state} />
      )}
    </div>
  )
}

export function videoPanelSlots(
  state: VideoWorkspaceController,
  canWrite: boolean,
  picker: ReturnType<typeof useVideoLayout>,
  visibleTasks: VideoWorkspaceController['tasks'],
) {
  if (canWrite) {
    const current = visibleTasks.findIndex((task) => task.registered.length > 0)
    const result = visibleTasks[current]?.registered[0]
    return {
      toolbar: (
        <div className={styles.toolbar}>
          {result && (
            <a className={styles.current} href={`#video-take-${current}`}>
              查看成片 · {result.assetName} v{result.version.versionNumber}
            </a>
          )}
          <LayoutPicker {...picker} />
        </div>
      ),
      tools: {
        label: '视频创作参数',
        placement: picker.layout === 'bottom' ? 'bottom' : 'before',
        children: <VideoEditor state={state} canWrite />,
      } as const,
    }
  }
  if (state.loading || state.loadError || !state.policies.length) return {}
  return {
    inspector: { label: '查看模型与参数', children: <VideoModelPanel state={state} canWrite={false} /> },
  }
}

type VideoLayout = 'side' | 'bottom'

const layoutKey = 'optisensus:project-video:layout'

function LayoutPicker({ layout, change }: ReturnType<typeof useVideoLayout>) {
  return (
    <div className={styles.layout} role="group" aria-label="生成参数位置">
      {(['side', 'bottom'] as const).map((value) => (
        <button
          type="button"
          key={value}
          aria-pressed={layout === value}
          onClick={() => {
            change(value)
            try {
              localStorage.setItem(layoutKey, value)
            } catch {
              /* 存储受限时仅在当前页切换。 */
            }
          }}
        >
          {value === 'side' ? '侧边' : '底部'}
        </button>
      ))}
    </div>
  )
}

export function useVideoLayout() {
  const [layout, change] = useState<VideoLayout>('side')
  useLayoutEffect(() => {
    try {
      if (localStorage.getItem(layoutKey) === 'bottom') change('bottom')
    } catch {
      /* 默认侧边 */
    }
  }, [])
  return { layout, change }
}
