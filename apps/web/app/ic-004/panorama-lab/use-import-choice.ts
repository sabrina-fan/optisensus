'use client'

import { useState, type ChangeEvent } from 'react'
import { inspectImageFile, type ImageInspection } from './image-inspection.ts'
import {
  INITIAL_IMPORT_FEEDBACK,
  buildImportedNode,
  importNodeSummary,
  type ImportFeedback,
  type ImportedNode,
  type ImportedNodeType,
} from './import-model.ts'

function ratioFeedback(inspection: ImageInspection): ImportFeedback {
  return {
    state: 'info',
    text: `检测到 2:1 图像（${inspection.width}×${inspection.height}）：${inspection.name}，请选择导入方式。`,
  }
}

function errorFeedback(error: unknown): ImportFeedback {
  const reason = error instanceof Error ? error.message : '无法读取图像'
  return { state: 'error', text: `读取失败：${reason}` }
}

export function useImportChoice() {
  const [pending, setPending] = useState<ImageInspection | null>(null)
  const [nodes, setNodes] = useState<ImportedNode[]>([])
  const [feedback, setFeedback] = useState<ImportFeedback>(INITIAL_IMPORT_FEEDBACK)

  const appendNode = (inspection: ImageInspection, type: ImportedNodeType): void => {
    const node = buildImportedNode(nodes.length + 1, inspection, type)
    setNodes([...nodes, node])
    setPending(null)
    const label = type === 'panorama' ? '全景图' : '普通图片'
    setFeedback({ state: 'ok', text: `已作为${label}导入：${importNodeSummary(node)}` })
  }

  const handleFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0]
    if (file === undefined) return
    setPending(null)
    setFeedback({ state: 'info', text: `正在读取图像尺寸：${file.name}…` })
    try {
      const inspection = await inspectImageFile(file)
      if (inspection.isPanoramaRatio) {
        setPending(inspection)
        setFeedback(ratioFeedback(inspection))
        return
      }
      appendNode(inspection, 'image')
    } catch (error) {
      setFeedback(errorFeedback(error))
    }
  }

  const handleChoose = (type: ImportedNodeType): void => {
    if (pending !== null) appendNode(pending, type)
  }

  return { pending, nodes, feedback, handleFile, handleChoose }
}
