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
import { DIRECTOR_NODE_ID } from './model.ts'
import { cameraCapturePlan, type CapturePlan } from './project.ts'
import type { PersistentDocument } from './use-persistent-document.ts'

export type CaptureState = {
  state: 'idle' | 'working' | 'ok' | 'error'
  text: string
}

async function createCaptureWrite(params: {
  document: LabDocument
  project: DirectorProject
  runtime: RuntimeTable
  loadFailure: string | null
}): Promise<{ result: DirectorCaptureResult; plan: CapturePlan }> {
  const block = captureBlockReason(params.project, params.runtime, params.loadFailure)
  if (block) throw new Error(`已阻止截图写回：${block}`)
  const plan = cameraCapturePlan(params.project, params.project.activeCameraId)
  const png = await renderDirectorPng({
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

export function useCaptureAction(options: {
  persistent: PersistentDocument
  project: DirectorProject
  runtime: RuntimeTable
  loadFailure: string | null
}): {
  captureState: CaptureState
  capturing: boolean
  capture: () => Promise<void>
} {
  const [captureState, setCaptureState] = useState<CaptureState>({ state: 'idle', text: '尚未截图' })
  const [capturing, setCapturing] = useState(false)
  const capturingRef = useRef(false)

  const capture = async (): Promise<void> => {
    if (capturingRef.current) return
    capturingRef.current = true
    setCapturing(true)
    setCaptureState({ state: 'working', text: '正在当前机位渲染并校验 PNG…' })
    const project = options.project
    try {
      const { result, plan } = await createCaptureWrite({
        document: options.persistent.documentRef.current,
        project,
        runtime: options.runtime,
        loadFailure: options.loadFailure,
      })
      options.persistent.commitDocument(result.document)
      setCaptureState({
        state: 'ok',
        text: `已写回 ${result.node.id} ← ${DIRECTOR_NODE_ID}（${plan.filename}，${result.media.bytes} 字节，${result.media.sha256?.slice(0, 12) ?? '无摘要'}…，来源 导演台 v${project.revision} · ${plan.camera.name}）`,
      })
    } catch (error) {
      setCaptureState({
        state: 'error',
        text: `截图写回失败，未创建图片节点：${errorMessage(error)}`,
      })
    } finally {
      capturingRef.current = false
      setCapturing(false)
    }
  }

  return { captureState, capturing, capture }
}
