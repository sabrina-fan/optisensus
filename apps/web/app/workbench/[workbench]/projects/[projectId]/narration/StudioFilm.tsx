'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PreviewPlayer } from './FinalCompositionCard.tsx'
import type { FinalCompositionState } from './use-final-composition.ts'
import css from './stage.module.css'

const Destination = createContext<HTMLDivElement | null>(null)
const Mount = createContext<((element: HTMLDivElement | null) => void) | null>(null)

export function FilmScreen({ children }: { children: ReactNode }) {
  const [target, mount] = useState<HTMLDivElement | null>(null)
  return (
    <Mount.Provider value={mount}>
      <Destination.Provider value={target}>{children}</Destination.Provider>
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
