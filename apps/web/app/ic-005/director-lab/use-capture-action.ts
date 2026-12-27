'use client'

import { useRef, useState } from 'react'
import {
  captureBlockReason,
  errorMessage,
  renderDirectorPng,
  runtimeMeshes,
  type RuntimeTable,
} from './capture.ts'
import { appendDirectorCapture, type DirectorCaptureResult } from './document.ts'
import type { DirectorProject, LabDocument } from './model.ts'
import { selectedCameraIds, cameraCapturePlan, type CapturePlan } from './project.ts'
import type { PersistentDocument } from './use-persistent-document.ts'

export type CaptureState = {
  state: 'idle' | 'working' | 'ok' | 'error'
  text: string
}

async function createCaptureWrite(params: {
  cameraId: string
  document: LabDocument
  project: DirectorProject
  runtime: RuntimeTable
  loadFailure: string | null
}): Promise<{ result: DirectorCaptureResult; plan: CapturePlan }> {
  const block = captureBlockReason(params.project, params.runtime, params.loadFailure)
  if (block) throw new Error(`已阻止截图写回：${block}`)
  const plan = cameraCapturePlan(params.project, params.cameraId)
  const png = await renderDirectorPng({
    archive: params.document.directorId !== undefined,
    project: params.project,
    cameraId: plan.camera.id,
    width: plan.width,
    height: plan.height,
    meshes: runtimeMeshes(params.project, params.runtime),
  })
  const result = appendDirectorCapture(params.document, {
    project: params.project,
    cameraId: plan.camera.id,
    width: plan.width,
    height: plan.height,
    dataUrl: png.dataUrl,
    bytes: png.bytes,
    sha256: png.sha256,
  })
  return { result, plan }
}

function captureIds(project: DirectorProject, batch: boolean) {
  const ids = batch ? selectedCameraIds(project) : [project.activeCameraId]
  if (!ids.length) throw new Error('请选择机位')
  return ids
}
export function useCaptureAction(options: {
  persistent: PersistentDocument
  project: DirectorProject
  runtime: RuntimeTable
  loadFailure: string | null
}): {
  captureState: CaptureState
  capturing: boolean
  capture: (mode?: 'current' | 'batch' | 'save') => Promise<void>
} {
  const [captureState, setCaptureState] = useState<CaptureState>({ state: 'idle', text: '尚未截图' })
  const [capturing, setCapturing] = useState(false)
  const capturingRef = useRef(false)

  const capture = async (mode: 'current' | 'batch' | 'save' = 'current'): Promise<void> => {
    if (capturingRef.current) return
    capturingRef.current = true
    setCapturing(true)
    setCaptureState({ state: 'working', text: '正在保存导演台…' })
    const project = options.project
    try {
      const start = options.persistent.documentRef.current
      if (mode === 'save' && options.persistent.saveCapture) {
        await options.persistent.saveCapture(start)
        setCaptureState({ state: 'ok', text: '已保存工程与机位 v' + project.revision })
        return
      }
      let document = start
      const ids = captureIds(project, mode === 'batch')
      const messages = []
      for (const cameraId of ids) {
        const { result, plan } = await createCaptureWrite({ ...options, document, cameraId })
        document = result.document
        messages.push(
          `${result.node.id} ← ${result.edge.fromNodeId}（${plan.filename}，${result.media.bytes} 字节，来源 导演台 v${project.revision} · ${plan.camera.name}）`,
        )
      }
      if (start !== options.persistent.documentRef.current) throw new Error('取景期间工程已修改')
      await options.persistent.saveCapture?.(document)
      options.persistent.commitDocument(document)
      setCaptureState({ state: 'ok', text: '已写回 ' + messages.join('、') })
    } catch (error) {
      setCaptureState({
        state: 'error',
        text: options.persistent.saveCapture
          ? `画布保存未确认，请刷新画布核对：${errorMessage(error)}`
          : `截图写回失败，未创建图片节点：${errorMessage(error)}`,
      })
    } finally {
      capturingRef.current = false
      setCapturing(false)
    }
  }

  return { captureState, capturing, capture }
}
