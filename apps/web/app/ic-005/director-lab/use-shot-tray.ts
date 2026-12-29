'use client'

import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { PersistentDocument } from './use-persistent-document.ts'
import type { DirectorProject, LabDocument } from './model.ts'
import type { PanoramaSourceContext, PanoramaPixels } from './panorama-source.ts'
import type { RuntimeTable } from './capture.ts'
import { writeBlocks } from './director-save.ts'
import { errorMessage } from './capture.ts'
import { stageShots, writeShots, type PendingShot, type ShotCount } from './staged-shots.ts'

export type CaptureState = {
  state: 'idle' | 'working' | 'ok' | 'error'
  text: string
}

export type CaptureOptions = {
  readPanorama: (doc: LabDocument) => Promise<PanoramaPixels | undefined>
  frame?: number | undefined
  persistent: PersistentDocument
  project: DirectorProject
  runtime: RuntimeTable
  loadFailure: string | null
  sourceContext?: PanoramaSourceContext | undefined
}
type Controls = {
  busy: MutableRefObject<boolean>
  setBusy: (value: boolean) => void
  status: (value: CaptureState) => void
}

function useTrayOperation({ busy, setBusy, status }: Controls) {
  return async (text: string, operation: () => Promise<string>) => {
    if (busy.current) return
    busy.current = true
    setBusy(true)
    status({ state: 'working', text })
    try {
      const result = await operation()
      status({ state: 'ok', text: result })
    } catch (error) {
      status({
        state: 'error',
        text:
          error instanceof DOMException && error.name === 'AbortError'
            ? '已取消取景，未更改机位'
            : errorMessage(error),
      })
    } finally {
      busy.current = false
      setBusy(false)
    }
  }
}

function useTraySession(controls: Controls, persistent: PersistentDocument) {
  const [cleared, setCleared] = useState<PendingShot[]>([])
  const [shots, setShots] = useState<PendingShot[]>([])
  function requestClose(close: () => void, blockedReason: string | null) {
    if (controls.busy.current) return
    if (shots.length && blockedReason !== writeBlocks[403]) {
      if (
        !window.confirm(`还有 ${shots.length} 张截图未写回。退出将清空暂存，已写回的图片会保留。确认退出？`)
      )
        return
    }
    close()
    // 独立实验室关闭舞台后仍保留控制器。画布则由外层处理未保存确认和卸载。
    if (!persistent.documentRef.current.directorId) {
      setShots([])
      setCleared([])
    }
  }
  function remove(id?: string) {
    if (controls.busy.current) return
    if (!id) setCleared(shots)
    const remaining = id ? shots.filter((s) => s.id !== id) : []
    setShots(remaining)
    controls.status({
      state: 'idle',
      text: remaining.length ? `暂存中还有 ${remaining.length} 张截图` : '暂无截图待写回',
    })
  }
  function undoClear() {
    if (controls.busy.current || shots.length || !cleared.length) return
    setShots(cleared)
    setCleared([])
    controls.status({ state: 'idle', text: `已恢复 ${cleared.length} 张暂存图` })
  }
  return { shots, setShots, setCleared, clearedCount: cleared.length, undoClear, requestClose, remove }
}

export function useShotTray(options: CaptureOptions, controls: Controls) {
  const { project, persistent, runtime, loadFailure, sourceContext } = options
  const session = useTraySession(controls, persistent)
  const { shots, setShots, setCleared } = session
  const current = useRef<AbortController | null>(null)
  const operate = useTrayOperation(controls)
  useEffect(() => () => current.current?.abort(), [])
  const stage = (count: ShotCount) =>
    operate('正在取景…', async () => {
      const abort = new AbortController()
      current.current = abort
      const document = persistent.documentRef.current
      try {
        const batch = await stageShots(
          { project, document, runtime, loadFailure, context: sourceContext, frame: options.frame },
          count,
          abort.signal,
        )
        if (document !== persistent.documentRef.current) throw new Error('取景期间工程已修改')
        setCleared([])
        setShots((prior) => [...prior, ...batch])
        return '已暂存 ' + batch.length + ' 张，尚未写回画布'
      } finally {
        current.current = null
      }
    })
  const write = (selection: PendingShot[]) =>
    operate('正在写回所选截图…', async () => {
      const chosen = new Set(selection.map((shot) => shot.id))
      const selected = shots.filter((shot) => chosen.has(shot.id))
      if (!selected.length) throw new Error('请先选择截图')
      const start = persistent.documentRef.current
      const next = writeShots(start, selected)
      await persistent.saveCapture?.(next)
      if (persistent.documentRef.current !== start) throw new Error('工程已变化，请刷新核对写回状态')
      persistent.commitDocument(next)
      setShots((prior) => prior.filter((shot) => !chosen.has(shot.id)))
      return '已写回 ' + selected.length + ' 张截图'
    })
  return {
    shots,
    clearedCount: session.clearedCount,
    undoClear: session.undoClear,
    requestClose: session.requestClose,
    write,
    stage,
    remove: session.remove,
    canCancel: !!current.current,
    cancel: () => current.current?.abort(),
  }
}
