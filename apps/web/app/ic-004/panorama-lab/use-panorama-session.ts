'use client'

import { useEffect, useState } from 'react'
import { DEFAULT_PANORAMA_KEY, panoramaSource } from './fixtures.ts'
import {
  defaultPanoramaView,
  loadStoredPanoramaView,
  saveStoredPanoramaView,
  type LoadStoredPanoramaView,
  type PanoramaView,
} from './panorama-view.ts'
import type { ParseResult } from '../../../lib/camera/validation.ts'

export type Feedback = { state: 'info' | 'ok' | 'error'; text: string }

function loadFeedback(action: string, loaded: LoadStoredPanoramaView): Feedback {
  if (loaded.status === 'stored') {
    return {
      state: 'ok',
      text: `${action}，恢复该图源保存的视角：yaw ${loaded.view.yaw}° · pitch ${loaded.view.pitch}° · fov ${loaded.view.fov}°`,
    }
  }
  if (loaded.status === 'corrupt') {
    return {
      state: 'error',
      text: `${action}，但本地记录损坏（${loaded.reason}），使用默认视角且未覆盖旧记录`,
    }
  }
  return { state: 'ok', text: `${action}，未找到视角记录，使用默认视角` }
}

export function usePanoramaSession() {
  const [sourceKey, setSourceKey] = useState(DEFAULT_PANORAMA_KEY)
  const [view, setView] = useState<PanoramaView>(defaultPanoramaView)
  const [hydrated, setHydrated] = useState(false)
  const [sourceFeedback, setSourceFeedback] = useState<Feedback>({
    state: 'info',
    text: '正在读取本机视角记录…',
  })

  useEffect(() => {
    const loaded = loadStoredPanoramaView(window.localStorage, DEFAULT_PANORAMA_KEY)
    setView(loaded.view)
    setHydrated(true)
    setSourceFeedback(
      loaded.status === 'default'
        ? {
            state: 'info',
            text: '本机尚未保存该图源视角，使用默认视角；编辑后仅保存在当前浏览器。',
          }
        : loadFeedback('已从本机恢复视角', loaded),
    )
  }, [])

  const source = panoramaSource(sourceKey)

  const applyView = (viewInput: unknown): ParseResult<PanoramaView> => {
    const saved = saveStoredPanoramaView(window.localStorage, source.key, viewInput)
    if (saved.ok) setView(saved.value)
    return saved
  }

  const replaceSource = (nextKey: string): void => {
    const nextSource = panoramaSource(nextKey)
    const loaded = loadStoredPanoramaView(window.localStorage, nextSource.key)
    setSourceKey(nextSource.key)
    setView(loaded.view)
    setSourceFeedback(loadFeedback(`已替换图源：${nextSource.title}`, loaded))
  }

  return {
    source,
    view,
    hydrated,
    sourceFeedback,
    applyView,
    replaceSource,
    adoptImported: setView,
  }
}
